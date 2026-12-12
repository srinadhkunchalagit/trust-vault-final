import { eq } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { db, nowUtcIso, type DbExecutor } from './db.ts';
import { auditLogs, documents } from '../src/db/schema.ts';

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

export async function recordAuditLog(
  params: {
    userId: string;
    username: string;
    action: AuditAction;
    documentId?: string | null;
    documentName?: string | null;
    ownerId?: string | null;
  },
  executor: DbExecutor = db
): Promise<void> {
  let resolvedOwnerId: string | null = params.ownerId ?? null;
  if (!resolvedOwnerId && params.documentId) {
    const rows = await executor
      .select({ ownerId: documents.ownerId })
      .from(documents)
      .where(eq(documents.documentId, params.documentId))
      .limit(1);
    resolvedOwnerId = rows[0]?.ownerId ?? null;
  }

  await executor.insert(auditLogs).values({
    auditId: uuidv4(),
    userId: params.userId,
    username: params.username,
    action: params.action,
    documentId: params.documentId ?? null,
    documentName: params.documentName ?? null,
    ownerId: resolvedOwnerId,
    timestamp: nowUtcIso(),
  });
}
