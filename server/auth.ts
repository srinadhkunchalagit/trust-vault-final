import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db, nowUtcIso } from './db.ts';
import { sessions, users } from '../src/db/schema.ts';

export const SESSION_COOKIE_NAME = 'tv_session';
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedUser {
  userId: string;
  username: string;
  createdAt: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  sessionToken?: string;
}

export function validateUsername(raw: unknown): { valid: boolean; error?: string; value?: string } {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Username is required.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Username cannot be empty.' };
  }
  if (trimmed.length < 3 || trimmed.length > 32) {
    return { valid: false, error: 'Username must be between 3 and 32 characters.' };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Username may only contain letters, numbers, dots, underscores, and hyphens.',
    };
  }
  return { valid: true, value: trimmed };
}

export function validatePasswordStrength(password: unknown): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (typeof password !== 'string' || password.length < 10) {
    errors.push('At least 10 characters');
  }
  if (typeof password !== 'string' || !/[A-Z]/.test(password)) {
    errors.push('At least one uppercase letter');
  }
  if (typeof password !== 'string' || !/[a-z]/.test(password)) {
    errors.push('At least one lowercase letter');
  }
  if (typeof password !== 'string' || !/[0-9]/.test(password)) {
    errors.push('At least one number');
  }
  if (typeof password !== 'string' || !/[^A-Za-z0-9]/.test(password)) {
    errors.push('At least one special character');
  }
  return { valid: errors.length === 0, errors };
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!hash || !hash.startsWith('$2')) {
    return false;
  }
  return bcrypt.compare(password, hash);
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: string }> {
  const token = crypto.randomBytes(32).toString('hex');
  const sessionId = hashSessionToken(token);
  const createdAt = nowUtcIso();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString();

  await db.insert(sessions).values({
    sessionId,
    userId,
    createdAt,
    expiresAt,
    revokedAt: null,
  });

  return { token, expiresAt };
}

export async function revokeSession(token: string): Promise<void> {
  const sessionId = hashSessionToken(token);
  await db
    .update(sessions)
    .set({ revokedAt: nowUtcIso() })
    .where(and(eq(sessions.sessionId, sessionId), isNull(sessions.revokedAt)));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: nowUtcIso() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function lookupSession(token: string): Promise<AuthenticatedUser | null> {
  if (!token || typeof token !== 'string') return null;
  const sessionId = hashSessionToken(token);
  const now = nowUtcIso();

  const rows = await db
    .select({
      userId: users.userId,
      username: users.username,
      createdAt: users.createdAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.userId, sessions.userId))
    .where(
      and(
        eq(sessions.sessionId, sessionId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  return rows[0];
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto');
  if (forwardedProto && forwardedProto.split(',')[0].trim() === 'https') {
    return true;
  }
  if (req.secure) {
    return true;
  }
  const origin = req.get('origin');
  if (origin && origin.startsWith('https://')) {
    return true;
  }
  const referer = req.get('referer');
  if (referer && referer.startsWith('https://')) {
    return true;
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  if (https) {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
      maxAge: SESSION_DURATION_MS,
    });
  } else {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_DURATION_MS,
    });
  }
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  if (https) {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
  } else {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
  }
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const user = await lookupSession(token);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Your session has expired or been signed out. Please log in again.' });
      return;
    }

    req.user = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    console.error('Authentication check failed:', err);
    res.status(500).json({ error: 'Database connection error while verifying your session.' });
  }
}

export function verifyCsrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  // Custom header cannot be forged cross-origin without CORS approval
  const requestedWith = req.get('x-requested-with');
  if (requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }

  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();

  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) {
        next();
        return;
      }
    } catch {
      // Fall through to block
    }
  }

  res.status(403).json({ error: 'Missing required security header for state-changing request.' });
}
