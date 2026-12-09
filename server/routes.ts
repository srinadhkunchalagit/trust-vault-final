import crypto from 'crypto';
import path from 'path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { recordAuditLog } from './audit.ts';
import {
  type AuthenticatedRequest,
  clearSessionCookie,
  createSession,
  hashPassword,
  lookupSession,
  requireAuth,
  revokeAllUserSessions,
  revokeSession,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  validatePasswordStrength,
  validateUsername,
  verifyPassword,
} from './auth.ts';
import { db, nowUtcIso, withTransaction } from './db.ts';
import {
  ALLOWED_FILE_SPECS,
  deletePrivateFile,
  MAX_FILE_SIZE_BYTES,
  readPrivateFile,
  sanitizeDownloadFilename,
  savePrivateFile,
  validateUploadedFile,
} from './storage.ts';

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function generateDocumentId(): string {
  for (let i = 0; i < 5; i++) {
    const candidate = `DOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const existing = db.prepare('SELECT 1 FROM documents WHERE document_id = ?').get(candidate);
    if (!existing) return candidate;
  }
  return `DOC-${uuidv4().slice(0, 8).toUpperCase()}`;
}

function isPreviewableExtension(originalFileName: string): boolean {
  const ext = path.extname(originalFileName || '').toLowerCase();
  const spec = ALLOWED_FILE_SPECS.find((item) => item.ext === ext);
  return Boolean(spec?.previewable);
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
});

export function createApiRouter(): express.Router {
  const router = express.Router();

  // ---------------- AUTH ROUTES ----------------

  router.post('/auth/register', authLimiter, async (req, res) => {
    try {
      const { username: rawUsername, password, confirmPassword } = req.body ?? {};

      const usernameCheck = validateUsername(rawUsername);
      if (!usernameCheck.valid || !usernameCheck.value) {
        res.status(400).json({ error: usernameCheck.error });
        return;
      }

      const username = usernameCheck.value;
      const usernameLower = username.toLowerCase();

      const existing = db
        .prepare('SELECT user_id FROM users WHERE username_lower = ?')
        .get(usernameLower);
      if (existing) {
        res.status(409).json({ error: 'This user name already exists' });
        return;
      }

      const passwordCheck = validatePasswordStrength(password);
      if (!passwordCheck.valid) {
        res.status(400).json({
          error: `Password does not meet security requirements: ${passwordCheck.errors.join(', ')}.`,
        });
        return;
      }

      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Password and confirm password do not match.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const userId = uuidv4();
      const createdAt = nowUtcIso();

      withTransaction(() => {
        db.prepare(`
          INSERT INTO users (user_id, username, username_lower, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(userId, username, usernameLower, passwordHash, createdAt);

        recordAuditLog({
          userId,
          username,
          action: 'Registered In',
          documentId: null,
          documentName: null,
        });
      });

      res.status(201).json({
        user: { userId, username, createdAt },
        message: 'Account registered successfully. You can now log in with your credentials.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('UNIQUE')) {
        res.status(409).json({ error: 'This user name already exists' });
        return;
      }
      console.error('Register error:', err);
      res.status(500).json({ error: 'Unable to complete registration right now. Please try again.' });
    }
  });

  router.post('/auth/login', authLimiter, async (req, res) => {
    try {
      const { username: rawUsername, password } = req.body ?? {};
      if (typeof rawUsername !== 'string' || !rawUsername.trim() || typeof password !== 'string' || !password) {
        res.status(400).json({ error: 'Please enter both username and password.' });
        return;
      }

      const usernameLower = rawUsername.trim().toLowerCase();
      const user = db
        .prepare(`
          SELECT user_id, username, password_hash, created_at
          FROM users
          WHERE username_lower = ?
        `)
        .get(usernameLower) as
        | { user_id: string; username: string; password_hash: string; created_at: string }
        | undefined;

      if (!user) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const passwordMatches = await verifyPassword(password, user.password_hash);
      if (!passwordMatches) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const session = createSession(user.user_id);
      setSessionCookie(req, res, session.token);

      recordAuditLog({
        userId: user.user_id,
        username: user.username,
        action: 'Logged In',
        documentId: null,
        documentName: null,
      });

      res.json({
        user: {
          userId: user.user_id,
          username: user.username,
          createdAt: user.created_at,
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  router.post('/auth/change-password', authLimiter, async (req, res) => {
    try {
      const { username: rawUsername, currentPassword, newPassword, confirmNewPassword } = req.body ?? {};

      if (typeof rawUsername !== 'string' || !rawUsername.trim()) {
        res.status(400).json({ error: 'Username is required.' });
        return;
      }
      if (typeof currentPassword !== 'string' || !currentPassword) {
        res.status(400).json({ error: 'Current password is required.' });
        return;
      }

      const usernameLower = rawUsername.trim().toLowerCase();
      const user = db
        .prepare(`
          SELECT user_id, username, password_hash
          FROM users
          WHERE username_lower = ?
        `)
        .get(usernameLower) as
        | { user_id: string; username: string; password_hash: string }
        | undefined;

      if (!user) {
        res.status(401).json({ error: 'Invalid username or current password.' });
        return;
      }

      const matches = await verifyPassword(currentPassword, user.password_hash);
      if (!matches) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      const passwordCheck = validatePasswordStrength(newPassword);
      if (!passwordCheck.valid) {
        res.status(400).json({
          error: `New password does not meet security requirements: ${passwordCheck.errors.join(', ')}.`,
        });
        return;
      }

      if (newPassword !== confirmNewPassword) {
        res.status(400).json({ error: 'New password and confirm new password do not match.' });
        return;
      }

      if (currentPassword === newPassword) {
        res.status(400).json({ error: 'New password must be different from your current password.' });
        return;
      }

      const newHash = await hashPassword(newPassword);

      withTransaction(() => {
        db.prepare(`
          UPDATE users
          SET password_hash = ?
          WHERE user_id = ?
        `).run(newHash, user.user_id);

        revokeAllUserSessions(user.user_id);

        recordAuditLog({
          userId: user.user_id,
          username: user.username,
          action: 'Password changed',
          documentId: null,
          documentName: null,
        });
      });

      clearSessionCookie(req, res);
      res.json({
        success: true,
        message: 'Password updated successfully. You can now log in using your new password.',
      });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'Unable to update password right now. Please try again.' });
    }
  });

  router.post('/auth/logout', (req: AuthenticatedRequest, res) => {
    try {
      const token = req.cookies?.[SESSION_COOKIE_NAME];
      if (token) {
        const user = lookupSession(token);
        revokeSession(token);
        if (user) {
          recordAuditLog({
            userId: user.userId,
            username: user.username,
            action: 'Logged Out',
            documentId: null,
            documentName: null,
          });
        }
      }
      clearSessionCookie(req, res);
      res.json({ success: true });
    } catch (err) {
      console.error('Logout error:', err);
      clearSessionCookie(req, res);
      res.status(500).json({ error: 'Unable to complete sign out.' });
    }
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // ---------------- DASHBOARD ROUTE ----------------

  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.userId;

      const uploadedRow = db
        .prepare(`
          SELECT COUNT(*) as count
          FROM documents d
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            AND NOT EXISTS (
              SELECT 1
              FROM document_permissions dp
              WHERE dp.document_id = d.document_id
                AND dp.access_status = 'GRANTED'
                AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
            )
        `)
        .get(userId) as { count: number };

      const sharedByUserRow = db
        .prepare(`
          SELECT COUNT(DISTINCT d.document_id) as count
          FROM documents d
          JOIN document_permissions dp ON dp.document_id = d.document_id
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            AND dp.access_status = 'GRANTED'
            AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
        `)
        .get(userId) as { count: number };

      const sharedWithUserRow = db
        .prepare(`
          SELECT COUNT(*) as count
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          WHERE dp.recipient_id = ?
            AND d.status = 'ACTIVE'
            AND dp.access_status = 'GRANTED'
            AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
        `)
        .get(userId) as { count: number };

      res.json({
        stats: {
          totalUploaded: uploadedRow.count,
          totalSharedByMe: sharedByUserRow.count,
          totalSharedWithMe: sharedWithUserRow.count,
        },
      });
    } catch (err) {
      console.error('Dashboard error:', err);
      res.status(500).json({ error: 'Unable to load dashboard metrics.' });
    }
  });

  // ---------------- DOCUMENT UPLOAD ----------------

  router.post(
    '/documents/upload',
    requireAuth,
    (req, res, next) => {
      uploadMiddleware.single('file')(req, res, (err) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'File size exceeds the 25 MB limit.' });
            return;
          }
          res.status(400).json({ error: `Upload error: ${err.message}` });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Failed to process uploaded file.' });
          return;
        }
        next();
      });
    },
    async (req: AuthenticatedRequest, res) => {
      let savedStorageKey: string | null = null;
      try {
        const user = req.user!;
        const file = req.file;

        if (!file) {
          res.status(400).json({ error: 'Please select a document file to upload.' });
          return;
        }

        const rawInputName =
          typeof req.body?.documentName === 'string' ? req.body.documentName.trim() : '';
        const parsedExt = path.extname(file.originalname || '');
        const defaultName =
          (parsedExt ? file.originalname.slice(0, -parsedExt.length) : file.originalname).trim() ||
          'Untitled Document';
        const finalDocName = rawInputName || defaultName;

        if (finalDocName.length > 120) {
          res.status(400).json({ error: 'Document name must be 120 characters or fewer.' });
          return;
        }

        const validation = validateUploadedFile(file.originalname, file.mimetype, file.size);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }

        savedStorageKey = await savePrivateFile(file.buffer);
        const documentId = generateDocumentId();
        const uploadedAt = nowUtcIso();

        withTransaction(() => {
          db.prepare(`
            INSERT INTO documents (
              document_id, owner_id, document_name, original_file_name,
              storage_key, file_type, mime_type, file_size, uploaded_at, deleted_at, status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'ACTIVE')
          `).run(
            documentId,
            user.userId,
            finalDocName,
            file.originalname,
            savedStorageKey!,
            validation.fileType,
            validation.canonicalMime,
            file.size,
            uploadedAt
          );

          recordAuditLog({
            userId: user.userId,
            username: user.username,
            action: 'Document uploaded',
            documentId,
            documentName: finalDocName,
          });
        });

        res.status(201).json({
          document: {
            documentId,
            documentName: finalDocName,
            originalFileName: file.originalname,
            fileType: validation.fileType,
            fileSize: file.size,
            uploadedAt,
          },
        });
      } catch (err) {
        if (savedStorageKey) {
          try {
            await deletePrivateFile(savedStorageKey);
          } catch {
            // Ignore cleanup errors
          }
        }
        console.error('Upload error:', err);
        res.status(500).json({ error: 'Document upload failed. Please try again.' });
      }
    }
  );

  // ---------------- MY DOCUMENTS & FILTERS ----------------

  router.get('/documents/my', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const params: Array<string> = [user.userId];
      let searchSql = '';
      if (search) {
        searchSql = ` AND LOWER(d.document_name) LIKE LOWER(?) ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const rows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.original_file_name,
            d.file_type,
            d.mime_type,
            d.file_size,
            d.uploaded_at
          FROM documents d
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            AND NOT EXISTS (
              SELECT 1
              FROM document_permissions dp
              WHERE dp.document_id = d.document_id
                AND dp.access_status = 'GRANTED'
                AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
            )
            ${searchSql}
          ORDER BY d.uploaded_at DESC
        `)
        .all(...params) as Array<{
        document_id: string;
        document_name: string;
        original_file_name: string;
        file_type: string;
        mime_type: string;
        file_size: number;
        uploaded_at: string;
      }>;

      const myUploadedCountRow = db
        .prepare(`
          SELECT COUNT(*) as count
          FROM documents d
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            AND NOT EXISTS (
              SELECT 1
              FROM document_permissions dp
              WHERE dp.document_id = d.document_id
                AND dp.access_status = 'GRANTED'
                AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
            )
        `)
        .get(user.userId) as { count: number };

      const sharedDocumentsCountRow = db
        .prepare(`
          SELECT COUNT(DISTINCT d.document_id) as count
          FROM documents d
          JOIN document_permissions dp ON dp.document_id = d.document_id
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            AND dp.access_status = 'GRANTED'
            AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
        `)
        .get(user.userId) as { count: number };

      res.json({
        documents: rows.map((row) => ({
          documentId: row.document_id,
          documentName: row.document_name,
          originalFileName: row.original_file_name,
          fileType: row.file_type,
          mimeType: row.mime_type,
          fileSize: row.file_size,
          uploadedAt: row.uploaded_at,
          previewable: isPreviewableExtension(row.original_file_name),
        })),
        counts: {
          myUploadedCount: myUploadedCountRow.count,
          sharedDocumentsCount: sharedDocumentsCountRow.count,
        },
      });
    } catch (err) {
      console.error('My documents error:', err);
      res.status(500).json({ error: 'Unable to load your uploaded documents.' });
    }
  });

  // Deduplicated permission view for My Documents filters (View Only, Download Only, Revoked)
  router.get('/documents/my-shared-permissions', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const permissionFilter =
        typeof req.query.permission === 'string' ? req.query.permission.toUpperCase() : 'VIEW';

      if (permissionFilter === 'VIEW' || permissionFilter === 'DOWNLOAD') {
        const rows = db
          .prepare(`
            SELECT
              d.document_id,
              d.document_name,
              d.original_file_name,
              d.file_type,
              GROUP_CONCAT(u.username, ', ') as recipients,
              MAX(COALESCE(dp.granted_at, dp.updated_at)) as shared_date
            FROM documents d
            JOIN document_permissions dp ON dp.document_id = d.document_id
            JOIN users u ON u.user_id = dp.recipient_id
            WHERE d.owner_id = ?
              AND d.status = 'ACTIVE'
              AND dp.access_status = 'GRANTED'
              AND dp.permission_type = ?
            GROUP BY d.document_id
            ORDER BY shared_date DESC
          `)
          .all(user.userId, permissionFilter) as Array<{
          document_id: string;
          document_name: string;
          original_file_name: string;
          file_type: string;
          recipients: string;
          shared_date: string;
        }>;

        res.json({
          items: rows.map((row) => ({
            documentId: row.document_id,
            documentName: row.document_name,
            fileType: row.file_type,
            recipientUsernames: row.recipients,
            sharedDate: row.shared_date,
            permissionType: permissionFilter as 'VIEW' | 'DOWNLOAD',
            previewable: isPreviewableExtension(row.original_file_name),
          })),
        });
        return;
      }

      // Filter: NONE (Revoked) — show documents with revoked/none permissions or zero active shares, deduplicated per document
      const rows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.original_file_name,
            d.file_type,
            d.uploaded_at,
            GROUP_CONCAT(
              CASE
                WHEN dp.permission_id IS NOT NULL AND (dp.access_status = 'REVOKED' OR dp.permission_type = 'NONE')
                THEN u.username
                ELSE NULL
              END,
              ', '
            ) as revoked_recipients,
            MAX(
              CASE
                WHEN dp.permission_id IS NOT NULL AND (dp.access_status = 'REVOKED' OR dp.permission_type = 'NONE')
                THEN COALESCE(dp.revoked_at, dp.updated_at)
                ELSE NULL
              END
            ) as latest_revoked_date,
            SUM(
              CASE
                WHEN dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD')
                THEN 1
                ELSE 0
              END
            ) as active_grants
          FROM documents d
          LEFT JOIN document_permissions dp ON dp.document_id = d.document_id
          LEFT JOIN users u ON u.user_id = dp.recipient_id
          WHERE d.owner_id = ? AND d.status = 'ACTIVE'
          GROUP BY d.document_id
          HAVING revoked_recipients IS NOT NULL OR active_grants = 0
          ORDER BY COALESCE(latest_revoked_date, d.uploaded_at) DESC
        `)
        .all(user.userId) as Array<{
        document_id: string;
        document_name: string;
        original_file_name: string;
        file_type: string;
        uploaded_at: string;
        revoked_recipients: string | null;
        latest_revoked_date: string | null;
        active_grants: number;
      }>;

      res.json({
        items: rows.map((row) => ({
          documentId: row.document_id,
          documentName: row.document_name,
          fileType: row.file_type,
          recipientUsernames: row.revoked_recipients || 'Not shared',
          sharedDate: row.latest_revoked_date || row.uploaded_at,
          permissionType: 'NONE' as const,
          previewable: isPreviewableExtension(row.original_file_name),
        })),
      });
    } catch (err) {
      console.error('My shared permissions error:', err);
      res.status(500).json({ error: 'Unable to load shared document permissions.' });
    }
  });

  // Shared documents shown on My Documents (deduplicated Shared by Me + Shared with Me) with permission & search filters
  router.get('/documents/my-shared', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const permissionFilter =
        typeof req.query.permission === 'string' ? req.query.permission.toUpperCase() : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      let permWhere = '';
      if (permissionFilter === 'VIEW') {
        permWhere = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'VIEW'`;
      } else if (permissionFilter === 'DOWNLOAD') {
        permWhere = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'DOWNLOAD'`;
      } else if (permissionFilter === 'NONE') {
        permWhere = ` AND (dp.access_status = 'REVOKED' OR dp.permission_type = 'NONE')`;
      } else {
        permWhere = ` AND (
          (dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD'))
          OR dp.access_status = 'REVOKED'
          OR dp.permission_type = 'NONE'
        )`;
      }

      const byMeParams: Array<string> = [user.userId];
      const withMeParams: Array<string> = [user.userId, user.userId];
      let searchWhere = '';
      if (search) {
        const pattern = `%${escapeLike(search)}%`;
        searchWhere = ` AND LOWER(d.document_name) LIKE LOWER(?) ESCAPE '\\'`;
        byMeParams.push(pattern);
        withMeParams.push(pattern);
      }

      const sharedByMeRows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.original_file_name,
            d.file_type,
            GROUP_CONCAT(u.username, ', ') as recipients,
            COUNT(DISTINCT CASE
              WHEN dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD') THEN dp.permission_type
              ELSE 'NONE'
            END) as distinct_perm_count,
            MIN(CASE
              WHEN dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD') THEN dp.permission_type
              ELSE 'NONE'
            END) as single_perm,
            MAX(COALESCE(dp.granted_at, dp.updated_at)) as shared_date
          FROM documents d
          JOIN document_permissions dp ON dp.document_id = d.document_id
          JOIN users u ON u.user_id = dp.recipient_id
          WHERE d.owner_id = ?
            AND d.status = 'ACTIVE'
            ${permWhere}
            ${searchWhere}
          GROUP BY d.document_id
          ORDER BY shared_date DESC
        `)
        .all(...byMeParams) as Array<{
        document_id: string;
        document_name: string;
        original_file_name: string;
        file_type: string;
        recipients: string;
        distinct_perm_count: number;
        single_perm: 'VIEW' | 'DOWNLOAD' | 'NONE';
        shared_date: string;
      }>;

      const sharedWithMeRows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.original_file_name,
            d.file_type,
            owner_u.username as owner_username,
            dp.permission_type,
            dp.access_status,
            COALESCE(dp.granted_at, dp.updated_at) as shared_date
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          JOIN users owner_u ON owner_u.user_id = d.owner_id
          WHERE dp.recipient_id = ?
            AND d.owner_id != ?
            AND d.status = 'ACTIVE'
            ${permWhere}
            ${searchWhere}
          ORDER BY shared_date DESC
        `)
        .all(...withMeParams) as Array<{
        document_id: string;
        document_name: string;
        original_file_name: string;
        file_type: string;
        owner_username: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        access_status: 'GRANTED' | 'REVOKED';
        shared_date: string;
      }>;

      const items = [
        ...sharedByMeRows.map((row) => {
          const permType: 'VIEW' | 'DOWNLOAD' | 'NONE' | 'MIXED' =
            row.distinct_perm_count > 1 ? 'MIXED' : row.single_perm;
          return {
            documentId: row.document_id,
            documentName: row.document_name,
            fileType: row.file_type,
            sharedDate: row.shared_date,
            counterpartLabel: `Shared with: ${row.recipients}`,
            permissionType: permType,
            permissionLabel:
              permType === 'MIXED'
                ? 'Mixed Permissions'
                : permType === 'VIEW'
                  ? 'View Only'
                  : permType === 'DOWNLOAD'
                    ? 'Download'
                    : 'Revoked',
            relation: 'SHARED_BY_ME' as const,
            previewable: isPreviewableExtension(row.original_file_name),
          };
        }),
        ...sharedWithMeRows.map((row) => {
          const effective: 'VIEW' | 'DOWNLOAD' | 'NONE' =
            row.access_status === 'GRANTED' &&
            (row.permission_type === 'VIEW' || row.permission_type === 'DOWNLOAD')
              ? row.permission_type
              : 'NONE';
          return {
            documentId: row.document_id,
            documentName: row.document_name,
            fileType: row.file_type,
            sharedDate: row.shared_date,
            counterpartLabel: `Owner: ${row.owner_username}`,
            permissionType: effective,
            permissionLabel:
              effective === 'VIEW'
                ? 'View Only'
                : effective === 'DOWNLOAD'
                  ? 'Download'
                  : 'Revoked',
            relation: 'SHARED_WITH_ME' as const,
            previewable: isPreviewableExtension(row.original_file_name),
          };
        }),
      ].sort((a, b) => new Date(b.sharedDate).getTime() - new Date(a.sharedDate).getTime());

      res.json({ items });
    } catch (err) {
      console.error('My shared documents error:', err);
      res.status(500).json({ error: 'Unable to load shared documents.' });
    }
  });

  // Recipient removes a shared-with-me document from their own access/list without affecting the owner's document
  router.delete('/documents/shared-with-me/:documentId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id === user.userId) {
        res.status(400).json({ error: 'You are the owner of this document.' });
        return;
      }

      const perm = db
        .prepare(`
          SELECT permission_id, permission_type, previous_permission
          FROM document_permissions
          WHERE document_id = ? AND recipient_id = ?
        `)
        .get(documentId, user.userId) as
        | {
            permission_id: string;
            permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
            previous_permission: 'VIEW' | 'DOWNLOAD' | 'NONE' | null;
          }
        | undefined;

      if (!perm) {
        res.status(404).json({ error: 'Shared document access entry not found.' });
        return;
      }

      const revokedPerm =
        perm.permission_type === 'VIEW' || perm.permission_type === 'DOWNLOAD'
          ? perm.permission_type
          : perm.previous_permission;

      withTransaction(() => {
        db.prepare(`
          DELETE FROM document_permissions
          WHERE document_id = ? AND recipient_id = ?
        `).run(documentId, user.userId);

        recordAuditLog({
          userId: user.userId,
          username: user.username,
          action:
            revokedPerm === 'DOWNLOAD'
              ? 'Access Revoked (Download)'
              : 'Access Revoked (View Only)',
          documentId,
          documentName: doc.document_name,
        });
      });

      res.json({
        success: true,
        message: 'Removed shared document from your access list. Original owner document remains untouched.',
      });
    } catch (err) {
      console.error('Remove shared-with-me error:', err);
      res.status(500).json({ error: 'Unable to remove shared document.' });
    }
  });

  // Owner removes active sharing for a document from their Shared Documents panel without deleting the original file
  router.delete('/documents/shared-by-me/:documentId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can remove sharing for this document.' });
        return;
      }

      const existingRows = db
        .prepare('SELECT permission_type, previous_permission FROM document_permissions WHERE document_id = ?')
        .all(documentId) as Array<{
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        previous_permission: 'VIEW' | 'DOWNLOAD' | 'NONE' | null;
      }>;

      if (existingRows.length === 0) {
        res.status(404).json({ error: 'No active shares found for this document.' });
        return;
      }

      const revokedLabels = new Set<'Access Revoked (View Only)' | 'Access Revoked (Download)'>();
      for (const row of existingRows) {
        const eff =
          row.permission_type === 'VIEW' || row.permission_type === 'DOWNLOAD'
            ? row.permission_type
            : row.previous_permission;
        revokedLabels.add(
          eff === 'DOWNLOAD' ? 'Access Revoked (Download)' : 'Access Revoked (View Only)'
        );
      }

      withTransaction(() => {
        db.prepare('DELETE FROM document_permissions WHERE document_id = ?').run(documentId);

        for (const actionLabel of revokedLabels) {
          recordAuditLog({
            userId: user.userId,
            username: user.username,
            action: actionLabel,
            documentId,
            documentName: doc.document_name,
          });
        }
      });

      res.json({
        success: true,
        message: 'Removed all sharing permissions for this document. Your uploaded file remains stored.',
      });
    } catch (err) {
      console.error('Remove shared-by-me error:', err);
      res.status(500).json({ error: 'Unable to remove shared document permissions.' });
    }
  });

  // ---------------- SHARED ACCESS CONTROL PAGE ----------------

  // List ONLY documents shared by the currently logged-in owner (with optional document name search)
  router.get('/documents/access-control/shared-documents', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const params: Array<string> = [user.userId];
      let searchSql = '';
      if (search) {
        searchSql = ` AND d.document_name LIKE ? ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const rows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.file_type,
            d.uploaded_at
          FROM documents d
          JOIN document_permissions dp ON dp.document_id = d.document_id
          WHERE d.owner_id = ? AND d.status = 'ACTIVE' ${searchSql}
          GROUP BY d.document_id
          ORDER BY MAX(dp.updated_at) DESC
        `)
        .all(...params) as Array<{
        document_id: string;
        document_name: string;
        file_type: string;
        uploaded_at: string;
      }>;

      res.json({
        documents: rows.map((row) => ({
          documentId: row.document_id,
          documentName: row.document_name,
          fileType: row.file_type,
          uploadedAt: row.uploaded_at,
        })),
      });
    } catch (err) {
      console.error('Shared documents selector error:', err);
      res.status(500).json({ error: 'Unable to load your shared documents.' });
    }
  });

  // List ONLY actual registered recipients from the logged-in owner's sharing records (with optional username search)
  router.get('/documents/access-control/shared-recipients', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const params: Array<string> = [user.userId];
      let searchSql = '';
      if (search) {
        searchSql = ` AND u.username LIKE ? ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const rows = db
        .prepare(`
          SELECT DISTINCT
            u.user_id,
            u.username,
            u.created_at
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          JOIN users u ON u.user_id = dp.recipient_id
          WHERE d.owner_id = ? AND d.status = 'ACTIVE' ${searchSql}
          ORDER BY u.username_lower ASC
        `)
        .all(...params) as Array<{
        user_id: string;
        username: string;
        created_at: string;
      }>;

      res.json({
        users: rows.map((u) => ({
          userId: u.user_id,
          username: u.username,
          createdAt: u.created_at,
        })),
      });
    } catch (err) {
      console.error('Shared recipients selector error:', err);
      res.status(500).json({ error: 'Unable to load shared recipients.' });
    }
  });

  // Assign Access by Document: show ONLY recipients to whom the selected document has been shared
  router.get('/documents/access-control/document/:documentId/recipients', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, file_type, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; file_type: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can manage access control.' });
        return;
      }

      const rows = db
        .prepare(`
          SELECT
            u.user_id,
            u.username,
            dp.permission_type,
            dp.access_status,
            dp.updated_at
          FROM document_permissions dp
          JOIN users u ON u.user_id = dp.recipient_id
          WHERE dp.document_id = ?
          ORDER BY u.username_lower ASC
        `)
        .all(documentId) as Array<{
        user_id: string;
        username: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        access_status: 'GRANTED' | 'REVOKED';
        updated_at: string;
      }>;

      res.json({
        document: {
          documentId: doc.document_id,
          documentName: doc.document_name,
          fileType: doc.file_type,
        },
        recipients: rows.map((u) => {
          const currentPermission: 'VIEW' | 'DOWNLOAD' | 'NONE' =
            u.access_status === 'GRANTED' &&
            (u.permission_type === 'VIEW' || u.permission_type === 'DOWNLOAD')
              ? u.permission_type
              : 'NONE';

          return {
            userId: u.user_id,
            username: u.username,
            permissionType: currentPermission,
            accessStatus: u.access_status,
            updatedAt: u.updated_at,
          };
        }),
      });
    } catch (err) {
      console.error('Shared document recipients fetch error:', err);
      res.status(500).json({ error: 'Unable to load recipients for this document.' });
    }
  });

  // List only actual currently registered users (excluding the logged-in user)
  router.get('/documents/access-control-users', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const rows = db
        .prepare(`
          SELECT user_id, username, created_at
          FROM users
          WHERE user_id != ?
          ORDER BY username_lower ASC
        `)
        .all(user.userId) as Array<{
        user_id: string;
        username: string;
        created_at: string;
      }>;

      res.json({
        users: rows.map((u) => ({
          userId: u.user_id,
          username: u.username,
          createdAt: u.created_at,
        })),
      });
    } catch (err) {
      console.error('Registered users list error:', err);
      res.status(500).json({ error: 'Unable to load currently registered users.' });
    }
  });

  // Assign Access by User: show ONLY documents shared with the selected recipient by the currently logged-in owner
  router.get('/documents/access-control/by-user/:recipientId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const recipientId = String(req.params.recipientId || '');

      if (!recipientId || recipientId === user.userId) {
        res.status(400).json({ error: 'Invalid registered user selected.' });
        return;
      }

      const recipient = db
        .prepare('SELECT user_id, username FROM users WHERE user_id = ?')
        .get(recipientId) as { user_id: string; username: string } | undefined;

      if (!recipient) {
        res.status(404).json({ error: 'Selected user is not registered.' });
        return;
      }

      const rows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.file_type,
            d.uploaded_at,
            dp.permission_type,
            dp.access_status,
            dp.updated_at
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          WHERE dp.recipient_id = ? AND d.owner_id = ? AND d.status = 'ACTIVE'
          ORDER BY dp.updated_at DESC
        `)
        .all(recipientId, user.userId) as Array<{
        document_id: string;
        document_name: string;
        file_type: string;
        uploaded_at: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        access_status: 'GRANTED' | 'REVOKED';
        updated_at: string;
      }>;

      res.json({
        recipient: {
          userId: recipient.user_id,
          username: recipient.username,
        },
        documents: rows.map((row) => {
          const currentPermission: 'VIEW' | 'DOWNLOAD' | 'NONE' =
            row.access_status === 'GRANTED' &&
            (row.permission_type === 'VIEW' || row.permission_type === 'DOWNLOAD')
              ? row.permission_type
              : 'NONE';

          return {
            documentId: row.document_id,
            documentName: row.document_name,
            fileType: row.file_type,
            uploadedAt: row.uploaded_at,
            permissionType: currentPermission,
            accessStatus: row.access_status,
            updatedAt: row.updated_at,
          };
        }),
      });
    } catch (err) {
      console.error('Access control by user error:', err);
      res.status(500).json({ error: 'Unable to load document permissions for this user.' });
    }
  });

  router.get('/documents/access-control/:documentId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, file_type, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; file_type: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can manage access control.' });
        return;
      }

      const params: Array<string> = [documentId, user.userId];
      let searchSql = '';
      if (search) {
        searchSql = ` AND u.username LIKE ? ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const users = db
        .prepare(`
          SELECT
            u.user_id,
            u.username,
            dp.permission_type,
            dp.access_status,
            dp.updated_at
          FROM users u
          LEFT JOIN document_permissions dp
            ON dp.recipient_id = u.user_id AND dp.document_id = ?
          WHERE u.user_id != ? ${searchSql}
          ORDER BY u.username_lower ASC
        `)
        .all(...params) as Array<{
        user_id: string;
        username: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE' | null;
        access_status: 'GRANTED' | 'REVOKED' | null;
        updated_at: string | null;
      }>;

      res.json({
        document: {
          documentId: doc.document_id,
          documentName: doc.document_name,
          fileType: doc.file_type,
        },
        users: users.map((u) => {
          const currentPermission: 'VIEW' | 'DOWNLOAD' | 'NONE' =
            u.access_status === 'GRANTED' &&
            (u.permission_type === 'VIEW' || u.permission_type === 'DOWNLOAD')
              ? u.permission_type
              : 'NONE';

          return {
            userId: u.user_id,
            username: u.username,
            permissionType: currentPermission,
            accessStatus: u.access_status,
            updatedAt: u.updated_at,
          };
        }),
      });
    } catch (err) {
      console.error('Access control fetch error:', err);
      res.status(500).json({ error: 'Unable to load access control settings.' });
    }
  });

  router.put('/documents/access-control/:documentId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');
      const { recipientId, permissionType } = req.body ?? {};

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can modify document access.' });
        return;
      }

      if (typeof recipientId !== 'string' || !recipientId || recipientId === user.userId) {
        res.status(400).json({ error: 'Invalid recipient selected.' });
        return;
      }

      if (permissionType !== 'VIEW' && permissionType !== 'DOWNLOAD' && permissionType !== 'NONE') {
        res.status(400).json({ error: 'Permission must be View Only, Download, or Revoked.' });
        return;
      }

      const recipient = db
        .prepare('SELECT user_id, username FROM users WHERE user_id = ?')
        .get(recipientId) as { user_id: string; username: string } | undefined;

      if (!recipient) {
        res.status(404).json({ error: 'Selected user is not registered.' });
        return;
      }

      const now = nowUtcIso();

      withTransaction(() => {
        const existing = db
          .prepare(`
            SELECT permission_id, permission_type, previous_permission, access_status
            FROM document_permissions
            WHERE document_id = ? AND recipient_id = ?
          `)
          .get(documentId, recipientId) as
          | {
              permission_id: string;
              permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
              previous_permission: 'VIEW' | 'DOWNLOAD' | 'NONE' | null;
              access_status: 'GRANTED' | 'REVOKED';
            }
          | undefined;

        if (permissionType === 'VIEW' || permissionType === 'DOWNLOAD') {
          const isNewShare = !existing || existing.access_status !== 'GRANTED';

          if (existing) {
            db.prepare(`
              UPDATE document_permissions
              SET permission_type = ?,
                  previous_permission = ?,
                  access_status = 'GRANTED',
                  granted_at = ?,
                  revoked_at = NULL,
                  updated_at = ?
              WHERE permission_id = ?
            `).run(permissionType, permissionType, now, now, existing.permission_id);
          } else {
            db.prepare(`
              INSERT INTO document_permissions (
                permission_id, document_id, owner_id, recipient_id,
                permission_type, previous_permission, access_status,
                granted_at, revoked_at, updated_at
              )
              VALUES (?, ?, ?, ?, ?, ?, 'GRANTED', ?, NULL, ?)
            `).run(
              uuidv4(),
              documentId,
              user.userId,
              recipientId,
              permissionType,
              permissionType,
              now,
              now
            );
          }

          if (isNewShare) {
            recordAuditLog({
              userId: user.userId,
              username: user.username,
              action: 'Document Shared',
              documentId,
              documentName: doc.document_name,
            });
          }

          recordAuditLog({
            userId: user.userId,
            username: user.username,
            action:
              permissionType === 'VIEW'
                ? 'Access granted (View Only)'
                : 'Access granted (Download)',
            documentId,
            documentName: doc.document_name,
          });
        } else {
          const prevPerm =
            existing && existing.permission_type !== 'NONE'
              ? existing.permission_type
              : existing?.previous_permission ?? null;

          if (existing) {
            db.prepare(`
              UPDATE document_permissions
              SET permission_type = 'NONE',
                  previous_permission = ?,
                  access_status = 'REVOKED',
                  revoked_at = ?,
                  updated_at = ?
              WHERE permission_id = ?
            `).run(prevPerm, now, now, existing.permission_id);
          } else {
            db.prepare(`
              INSERT INTO document_permissions (
                permission_id, document_id, owner_id, recipient_id,
                permission_type, previous_permission, access_status,
                granted_at, revoked_at, updated_at
              )
              VALUES (?, ?, ?, ?, 'NONE', NULL, 'REVOKED', NULL, ?, ?)
            `).run(uuidv4(), documentId, user.userId, recipientId, now, now);
          }

          recordAuditLog({
            userId: user.userId,
            username: user.username,
            action:
              prevPerm === 'DOWNLOAD'
                ? 'Access Revoked (Download)'
                : 'Access Revoked (View Only)',
            documentId,
            documentName: doc.document_name,
          });
        }
      });

      res.json({
        success: true,
        permissionType,
        recipientUsername: recipient.username,
      });
    } catch (err) {
      console.error('Update access control error:', err);
      res.status(500).json({ error: 'Unable to save permission change.' });
    }
  });

  router.post('/documents/access-control/:documentId/bulk', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');
      const rawPermissions = req.body?.permissions;

      if (!Array.isArray(rawPermissions)) {
        res.status(400).json({ error: 'Invalid permissions payload.' });
        return;
      }

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can share or modify access for this document.' });
        return;
      }

      const updates: Array<{ recipientId: string; permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE' }> = [];
      for (const item of rawPermissions) {
        const recipientId = typeof item?.recipientId === 'string' ? item.recipientId.trim() : '';
        const permissionType = item?.permissionType;
        if (!recipientId || recipientId === user.userId) {
          res.status(400).json({ error: 'Invalid recipient included in sharing request.' });
          return;
        }
        if (permissionType !== 'VIEW' && permissionType !== 'DOWNLOAD' && permissionType !== 'NONE') {
          res.status(400).json({ error: 'Each permission must be View Only, Download, or Revoked.' });
          return;
        }
        const recipient = db
          .prepare('SELECT user_id FROM users WHERE user_id = ?')
          .get(recipientId) as { user_id: string } | undefined;
        if (!recipient) {
          res.status(404).json({ error: 'One or more selected recipients are not registered.' });
          return;
        }
        updates.push({ recipientId, permissionType });
      }

      const now = nowUtcIso();
      let changesApplied = 0;

      withTransaction(() => {
        for (const item of updates) {
          const existing = db
            .prepare(`
              SELECT permission_id, permission_type, previous_permission, access_status
              FROM document_permissions
              WHERE document_id = ? AND recipient_id = ?
            `)
            .get(documentId, item.recipientId) as
            | {
                permission_id: string;
                permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
                previous_permission: 'VIEW' | 'DOWNLOAD' | 'NONE' | null;
                access_status: 'GRANTED' | 'REVOKED';
              }
            | undefined;

          const currentEffective: 'VIEW' | 'DOWNLOAD' | 'NONE' =
            existing &&
            existing.access_status === 'GRANTED' &&
            (existing.permission_type === 'VIEW' || existing.permission_type === 'DOWNLOAD')
              ? existing.permission_type
              : 'NONE';

          if (currentEffective === item.permissionType) {
            continue;
          }

          changesApplied += 1;

          if (item.permissionType === 'VIEW' || item.permissionType === 'DOWNLOAD') {
            const isNewShare = !existing || existing.access_status !== 'GRANTED';

            if (existing) {
              db.prepare(`
                UPDATE document_permissions
                SET permission_type = ?,
                    previous_permission = ?,
                    access_status = 'GRANTED',
                    granted_at = ?,
                    revoked_at = NULL,
                    updated_at = ?
                WHERE permission_id = ?
              `).run(item.permissionType, item.permissionType, now, now, existing.permission_id);
            } else {
              db.prepare(`
                INSERT INTO document_permissions (
                  permission_id, document_id, owner_id, recipient_id,
                  permission_type, previous_permission, access_status,
                  granted_at, revoked_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, 'GRANTED', ?, NULL, ?)
              `).run(
                uuidv4(),
                documentId,
                user.userId,
                item.recipientId,
                item.permissionType,
                item.permissionType,
                now,
                now
              );
            }

            if (isNewShare) {
              recordAuditLog({
                userId: user.userId,
                username: user.username,
                action: 'Document Shared',
                documentId,
                documentName: doc.document_name,
              });
            }

            recordAuditLog({
              userId: user.userId,
              username: user.username,
              action:
                item.permissionType === 'VIEW'
                  ? 'Access granted (View Only)'
                  : 'Access granted (Download)',
              documentId,
              documentName: doc.document_name,
            });
          } else if (existing) {
            const prevPerm =
              existing.permission_type !== 'NONE'
                ? existing.permission_type
                : existing.previous_permission ?? null;

            db.prepare(`
              UPDATE document_permissions
              SET permission_type = 'NONE',
                  previous_permission = ?,
                  access_status = 'REVOKED',
                  revoked_at = ?,
                  updated_at = ?
              WHERE permission_id = ?
            `).run(prevPerm, now, now, existing.permission_id);

            recordAuditLog({
              userId: user.userId,
              username: user.username,
              action:
                prevPerm === 'DOWNLOAD'
                  ? 'Access Revoked (Download)'
                  : 'Access Revoked (View Only)',
              documentId,
              documentName: doc.document_name,
            });
          }
        }
      });

      res.json({
        success: true,
        changesApplied,
      });
    } catch (err) {
      console.error('Bulk update access control error:', err);
      res.status(500).json({ error: 'Unable to save sharing permissions.' });
    }
  });

  // ---------------- SHARED BY ME PAGE ----------------

  router.get('/documents/shared-by-me-list', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const permissionFilter =
        typeof req.query.permission === 'string' ? req.query.permission.toUpperCase() : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      let filterClause = '';
      const params: Array<string> = [user.userId];

      if (permissionFilter === 'VIEW') {
        filterClause = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'VIEW'`;
      } else if (permissionFilter === 'DOWNLOAD') {
        filterClause = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'DOWNLOAD'`;
      } else if (permissionFilter === 'NONE') {
        filterClause = ` AND (dp.access_status = 'REVOKED' OR dp.permission_type = 'NONE')`;
      }

      if (search) {
        filterClause += ` AND LOWER(d.document_name) LIKE LOWER(?) ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const rows = db
        .prepare(`
          SELECT
            dp.permission_id,
            d.document_id,
            d.document_name,
            d.file_type,
            u.user_id as recipient_id,
            u.username as recipient_username,
            dp.permission_type,
            dp.access_status,
            COALESCE(dp.granted_at, dp.updated_at) as shared_date
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          JOIN users u ON u.user_id = dp.recipient_id
          WHERE d.owner_id = ? AND d.status = 'ACTIVE' ${filterClause}
          ORDER BY dp.updated_at DESC
        `)
        .all(...params) as Array<{
        permission_id: string;
        document_id: string;
        document_name: string;
        file_type: string;
        recipient_id: string;
        recipient_username: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        access_status: 'GRANTED' | 'REVOKED';
        shared_date: string;
      }>;

      res.json({
        shares: rows.map((row) => ({
          permissionId: row.permission_id,
          documentId: row.document_id,
          documentName: row.document_name,
          fileType: row.file_type,
          recipientId: row.recipient_id,
          recipientUsername: row.recipient_username,
          permissionType:
            row.access_status === 'GRANTED' &&
            (row.permission_type === 'VIEW' || row.permission_type === 'DOWNLOAD')
              ? row.permission_type
              : ('NONE' as const),
          accessStatus: row.access_status,
          sharedDate: row.shared_date,
        })),
      });
    } catch (err) {
      console.error('Shared by me list error:', err);
      res.status(500).json({ error: 'Unable to load shared documents.' });
    }
  });

  // ---------------- SHARED WITH ME PAGE ----------------

  router.get('/documents/shared-with-me', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const permissionFilter =
        typeof req.query.permission === 'string' ? req.query.permission.toUpperCase() : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      let filterClause = '';
      if (permissionFilter === 'VIEW') {
        filterClause = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'VIEW'`;
      } else if (permissionFilter === 'DOWNLOAD') {
        filterClause = ` AND dp.access_status = 'GRANTED' AND dp.permission_type = 'DOWNLOAD'`;
      } else if (permissionFilter === 'NONE') {
        filterClause = ` AND (dp.access_status = 'REVOKED' OR dp.permission_type = 'NONE')`;
      } else {
        filterClause = ` AND (
          (dp.access_status = 'GRANTED' AND dp.permission_type IN ('VIEW', 'DOWNLOAD'))
          OR dp.access_status = 'REVOKED'
          OR dp.permission_type = 'NONE'
        )`;
      }

      const params: Array<string> = [user.userId];
      if (search) {
        filterClause += ` AND LOWER(d.document_name) LIKE LOWER(?) ESCAPE '\\'`;
        params.push(`%${escapeLike(search)}%`);
      }

      const rows = db
        .prepare(`
          SELECT
            d.document_id,
            d.document_name,
            d.original_file_name,
            d.file_type,
            d.mime_type,
            d.file_size,
            owner_u.username as owner_username,
            dp.permission_type,
            dp.access_status,
            COALESCE(dp.granted_at, dp.updated_at) as shared_date
          FROM document_permissions dp
          JOIN documents d ON d.document_id = dp.document_id
          JOIN users owner_u ON owner_u.user_id = d.owner_id
          WHERE dp.recipient_id = ?
            AND d.status = 'ACTIVE'
            ${filterClause}
          ORDER BY dp.updated_at DESC
        `)
        .all(...params) as Array<{
        document_id: string;
        document_name: string;
        original_file_name: string;
        file_type: string;
        mime_type: string;
        file_size: number;
        owner_username: string;
        permission_type: 'VIEW' | 'DOWNLOAD' | 'NONE';
        access_status: 'GRANTED' | 'REVOKED';
        shared_date: string;
      }>;

      res.json({
        documents: rows.map((row) => ({
          documentId: row.document_id,
          documentName: row.document_name,
          originalFileName: row.original_file_name,
          fileType: row.file_type,
          mimeType: row.mime_type,
          fileSize: row.file_size,
          ownerUsername: row.owner_username,
          permissionType:
            row.access_status === 'GRANTED' &&
            (row.permission_type === 'VIEW' || row.permission_type === 'DOWNLOAD')
              ? row.permission_type
              : ('NONE' as const),
          sharedDate: row.shared_date,
          previewable: isPreviewableExtension(row.original_file_name),
        })),
      });
    } catch (err) {
      console.error('Shared with me error:', err);
      res.status(500).json({ error: 'Unable to load documents shared with you.' });
    }
  });

  // ---------------- VIEW, DOWNLOAD & DELETE ----------------

  router.get('/documents/:documentId/metadata', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT d.document_id, d.owner_id, d.document_name, d.original_file_name,
                 d.file_type, d.mime_type, d.file_size, d.uploaded_at, d.status,
                 u.username as owner_username
          FROM documents d
          JOIN users u ON u.user_id = d.owner_id
          WHERE d.document_id = ?
        `)
        .get(documentId) as
        | {
            document_id: string;
            owner_id: string;
            document_name: string;
            original_file_name: string;
            file_type: string;
            mime_type: string;
            file_size: number;
            uploaded_at: string;
            status: string;
            owner_username: string;
          }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found or has been deleted.' });
        return;
      }

      let accessMode: 'OWNER' | 'VIEW' | 'DOWNLOAD' | null = null;
      if (doc.owner_id === user.userId) {
        accessMode = 'OWNER';
      } else {
        const perm = db
          .prepare(`
            SELECT permission_type, access_status
            FROM document_permissions
            WHERE document_id = ? AND recipient_id = ?
          `)
          .get(documentId, user.userId) as
          | { permission_type: string; access_status: string }
          | undefined;

        if (perm?.access_status === 'REVOKED' || perm?.permission_type === 'NONE') {
          res.status(403).json({ error: 'Your access to this document has been revoked.' });
          return;
        }
        if (perm?.access_status === 'GRANTED' && (perm.permission_type === 'VIEW' || perm.permission_type === 'DOWNLOAD')) {
          accessMode = perm.permission_type;
        }
      }

      if (!accessMode) {
        res.status(403).json({ error: 'You do not have permission to access this document.' });
        return;
      }

      res.json({
        document: {
          documentName: doc.document_name,
          originalFileName: doc.original_file_name,
          fileType: doc.file_type,
          mimeType: doc.mime_type,
          fileSize: doc.file_size,
          uploadedAt: doc.uploaded_at,
          ownerUsername: doc.owner_username,
          accessMode,
          previewable: isPreviewableExtension(doc.original_file_name),
        },
      });
    } catch (err) {
      console.error('Document metadata error:', err);
      res.status(500).json({ error: 'Unable to fetch document metadata.' });
    }
  });

  router.get('/documents/:documentId/view', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, original_file_name,
                 storage_key, mime_type, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | {
            document_id: string;
            owner_id: string;
            document_name: string;
            original_file_name: string;
            storage_key: string;
            mime_type: string;
            status: string;
          }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found or has been deleted.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        const perm = db
          .prepare(`
            SELECT permission_type, access_status
            FROM document_permissions
            WHERE document_id = ? AND recipient_id = ?
          `)
          .get(documentId, user.userId) as
          | { permission_type: string; access_status: string }
          | undefined;

        if (perm?.access_status === 'REVOKED' || perm?.permission_type === 'NONE') {
          res.status(403).json({ error: 'Your access to this document has been revoked.' });
          return;
        }
        if (
          !perm ||
          perm.access_status !== 'GRANTED' ||
          (perm.permission_type !== 'VIEW' && perm.permission_type !== 'DOWNLOAD')
        ) {
          res.status(403).json({ error: 'You do not have permission to view this document.' });
          return;
        }
      }

      const fileBuffer = await readPrivateFile(doc.storage_key);

      recordAuditLog({
        userId: user.userId,
        username: user.username,
        action: 'Document viewed',
        documentId: doc.document_id,
        documentName: doc.document_name,
        ownerId: doc.owner_id,
      });

      const safeName = sanitizeDownloadFilename(doc.original_file_name);
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(fileBuffer);
    } catch (err) {
      console.error('View document error:', err);
      res.status(500).json({ error: 'Unable to load document preview from private storage.' });
    }
  });

  router.get('/documents/:documentId/download', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, original_file_name,
                 storage_key, mime_type, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | {
            document_id: string;
            owner_id: string;
            document_name: string;
            original_file_name: string;
            storage_key: string;
            mime_type: string;
            status: string;
          }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found or has been deleted.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        const perm = db
          .prepare(`
            SELECT permission_type, access_status
            FROM document_permissions
            WHERE document_id = ? AND recipient_id = ?
          `)
          .get(documentId, user.userId) as
          | { permission_type: string; access_status: string }
          | undefined;

        if (perm?.access_status === 'REVOKED' || perm?.permission_type === 'NONE') {
          res.status(403).json({ error: 'Your access to this document has been revoked.' });
          return;
        }
        if (!perm || perm.access_status !== 'GRANTED' || perm.permission_type !== 'DOWNLOAD') {
          res.status(403).json({ error: 'You do not have permission to download this document.' });
          return;
        }
      }

      const fileBuffer = await readPrivateFile(doc.storage_key);

      recordAuditLog({
        userId: user.userId,
        username: user.username,
        action: 'Document downloaded',
        documentId: doc.document_id,
        documentName: doc.document_name,
        ownerId: doc.owner_id,
      });

      const safeName = sanitizeDownloadFilename(doc.original_file_name);
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(fileBuffer);
    } catch (err) {
      console.error('Download document error:', err);
      res.status(500).json({ error: 'Download failed. Unable to retrieve file from private storage.' });
    }
  });

  router.delete('/documents/:documentId', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const documentId = String(req.params.documentId || '');

      const doc = db
        .prepare(`
          SELECT document_id, owner_id, document_name, storage_key, status
          FROM documents
          WHERE document_id = ?
        `)
        .get(documentId) as
        | { document_id: string; owner_id: string; document_name: string; storage_key: string; status: string }
        | undefined;

      if (!doc || doc.status !== 'ACTIVE') {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      if (doc.owner_id !== user.userId) {
        res.status(403).json({ error: 'Only the document owner can delete this document.' });
        return;
      }

      const now = nowUtcIso();

      withTransaction(() => {
        db.prepare(`
          UPDATE documents
          SET status = 'DELETED', deleted_at = ?
          WHERE document_id = ?
        `).run(now, documentId);

        db.prepare(`
          DELETE FROM document_permissions
          WHERE document_id = ?
        `).run(documentId);

        recordAuditLog({
          userId: user.userId,
          username: user.username,
          action: 'Document deleted',
          documentId,
          documentName: doc.document_name,
        });
      });

      await deletePrivateFile(doc.storage_key);

      res.json({ success: true, message: 'Document permanently deleted and all recipient access revoked.' });
    } catch (err) {
      console.error('Delete document error:', err);
      res.status(500).json({ error: 'Failed to delete document.' });
    }
  });

  // ---------------- SCOPED OWNER AUDIT TRAIL ----------------

  router.get('/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.user!;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
      const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';

      const clauses: string[] = [
        `a.action NOT LIKE 'Access Removed%'`,
        `LOWER(a.action) != 'password changed'`,
        `(
          COALESCE(a.owner_id, d.owner_id) = ?
          OR (a.user_id = ? AND a.document_id IS NULL)
          OR (
            a.action = 'Logged In'
            AND a.document_id IS NULL
            AND EXISTS (
              SELECT 1
              FROM audit_logs b
              LEFT JOIN documents bd ON bd.document_id = b.document_id
              WHERE b.user_id = a.user_id
                AND b.document_id IS NOT NULL
                AND COALESCE(b.owner_id, bd.owner_id) = ?
                AND b.action IN ('Document viewed', 'Document downloaded')
                AND b.timestamp >= a.timestamp
                AND NOT EXISTS (
                  SELECT 1
                  FROM audit_logs sep
                  WHERE sep.user_id = a.user_id
                    AND sep.action IN ('Logged In', 'Logged Out')
                    AND sep.timestamp > a.timestamp
                    AND sep.timestamp <= b.timestamp
                )
            )
          )
        )`,
      ];
      const params: Array<string> = [user.userId, user.userId, user.userId];

      if (search) {
        const pattern = `%${escapeLike(search)}%`;
        clauses.push(`(a.username LIKE ? ESCAPE '\\' OR COALESCE(a.document_name, d.document_name, '') LIKE ? ESCAPE '\\')`);
        params.push(pattern, pattern);
      }

      if (action && action !== 'ALL') {
        if (action === 'Registered In') {
          clauses.push(`a.action IN ('Registered In', 'Registered')`);
        } else if (action === 'Access granted (Download)' || action === 'Access granted (Downloaded)') {
          clauses.push(
            `a.action IN ('Access granted (Download)', 'Access granted (Downloaded)', 'Access granted (Download Only)')`
          );
        } else {
          clauses.push('a.action = ?');
          params.push(action);
        }
      }

      if (dateFrom && !Number.isNaN(Date.parse(dateFrom))) {
        clauses.push('a.timestamp >= ?');
        params.push(new Date(dateFrom).toISOString());
      } else if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        clauses.push('a.timestamp >= ?');
        params.push(`${dateParam}T00:00:00.000Z`);
      }

      if (dateTo && !Number.isNaN(Date.parse(dateTo))) {
        clauses.push('a.timestamp <= ?');
        params.push(new Date(dateTo).toISOString());
      } else if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        clauses.push('a.timestamp <= ?');
        params.push(`${dateParam}T23:59:59.999Z`);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

      const rows = db
        .prepare(`
          SELECT
            a.audit_id,
            a.username,
            a.action,
            COALESCE(a.document_name, d.document_name) as document_name,
            a.timestamp
          FROM audit_logs a
          LEFT JOIN documents d ON d.document_id = a.document_id
          ${whereSql}
          ORDER BY a.timestamp DESC
          LIMIT 500
        `)
        .all(...params) as Array<{
        audit_id: string;
        username: string;
        action: string;
        document_name: string | null;
        timestamp: string;
      }>;

      res.json({
        logs: rows.map((row) => ({
          auditId: row.audit_id,
          username: row.username,
          action: row.action,
          documentName: row.document_name,
          timestamp: row.timestamp,
        })),
      });
    } catch (err) {
      console.error('Audit logs error:', err);
      res.status(500).json({ error: 'Unable to load audit trail.' });
    }
  });

  return router;
}
