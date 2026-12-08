import { v4 as uuidv4 } from 'uuid';
import { db, nowUtcIso } from './db.ts';

export type AuditAction =
  | 'Registered'
  | 'Registered In'
  | 'Logged In'
  | 'Logged Out'
  | 'Password changed'
  | 'Document uploaded'
  | 'Document viewed'
  | 'Document downloaded'
  | 'Document Shared'
  | 'Access granted (View Only)'
  | 'Access granted (Download)'
  | 'Access granted (Download Only)'
  | 'Access granted (Downloaded)'
  | 'Access revoked'
  | 'Access Revoked (View Only)'
  | 'Access Revoked (Download)'
  | 'Access Removed (Access revoked)'
  | 'Shared access removed'
  | 'Access Removed (Shared access removed)'
  | 'Document deleted';

export function recordAuditLog(params: {
  userId: string;
  username: string;
  action: AuditAction;
  documentId?: string | null;
  documentName?: string | null;
  ownerId?: string | null;
}): void {
  let resolvedOwnerId: string | null = params.ownerId ?? null;
  if (!resolvedOwnerId && params.documentId) {
    const row = db
      .prepare('SELECT owner_id FROM documents WHERE document_id = ?')
      .get(params.documentId) as { owner_id: string } | undefined;
    resolvedOwnerId = row?.owner_id ?? null;
  }

  const stmt = db.prepare(`
    INSERT INTO audit_logs (audit_id, user_id, username, action, document_id, document_name, owner_id, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    uuidv4(),
    params.userId,
    params.username,
    params.action,
    params.documentId ?? null,
    params.documentName ?? null,
    resolvedOwnerId,
    nowUtcIso()
  );
}
