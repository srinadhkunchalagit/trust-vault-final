import path from 'path';
import { eq } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { db, nowUtcIso, type DbExecutor } from './db.ts';
import { documentBlobs } from '../src/db/schema.ts';

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface AllowedFileSpec {
  ext: string;
  label: string;
  mimes: string[];
  previewable: boolean;
}

export const ALLOWED_FILE_SPECS: AllowedFileSpec[] = [
  { ext: '.pdf', label: 'PDF', mimes: ['application/pdf'], previewable: true },
  {
    ext: '.doc',
    label: 'DOC',
    mimes: ['application/msword', 'application/octet-stream'],
    previewable: false,
  },
  {
    ext: '.docx',
    label: 'DOCX',
    mimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
    ],
    previewable: false,
  },
  {
    ext: '.xls',
    label: 'XLS',
    mimes: ['application/vnd.ms-excel', 'application/octet-stream'],
    previewable: false,
  },
  {
    ext: '.xlsx',
    label: 'XLSX',
    mimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'application/octet-stream',
    ],
    previewable: false,
  },
  { ext: '.txt', label: 'TXT', mimes: ['text/plain'], previewable: true },
  { ext: '.csv', label: 'CSV', mimes: ['text/csv', 'text/plain', 'application/vnd.ms-excel'], previewable: true },
  { ext: '.md', label: 'MD', mimes: ['text/markdown', 'text/plain'], previewable: true },
  { ext: '.json', label: 'JSON', mimes: ['application/json', 'text/plain'], previewable: true },
  { ext: '.png', label: 'PNG', mimes: ['image/png'], previewable: true },
  { ext: '.jpg', label: 'JPG', mimes: ['image/jpeg'], previewable: true },
  { ext: '.jpeg', label: 'JPEG', mimes: ['image/jpeg'], previewable: true },
  { ext: '.webp', label: 'WEBP', mimes: ['image/webp'], previewable: true },
  { ext: '.gif', label: 'GIF', mimes: ['image/gif'], previewable: true },
];

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function validateUploadedFile(originalName: string, mimeType: string, size: number) {
  const ext = path.extname(originalName || '').toLowerCase();
  const spec = ALLOWED_FILE_SPECS.find((item) => item.ext === ext);

  if (!spec) {
    return {
      valid: false as const,
      error: `Unsupported file format (${ext || 'unknown'}). Allowed formats: PDF, DOC, DOCX, XLS, XLSX, TXT, CSV, MD, JSON, PNG, JPG, WEBP, GIF.`,
    };
  }

  if (size <= 0) {
    return { valid: false as const, error: 'Uploaded file is empty.' };
  }

  if (size > MAX_FILE_SIZE_BYTES) {
    return { valid: false as const, error: 'File size exceeds the 25 MB limit.' };
  }

  const normalizedMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (normalizedMime && !spec.mimes.includes(normalizedMime)) {
    return {
      valid: false as const,
      error: `File content type (${normalizedMime}) does not match the ${spec.label} extension.`,
    };
  }

  return {
    valid: true as const,
    fileType: spec.label,
    canonicalMime: MIME_BY_EXT[ext] || 'application/octet-stream',
    previewable: spec.previewable,
  };
}

function validateStorageKey(storageKey: string): string {
  if (!storageKey || !/^[a-zA-Z0-9_-]+\.bin$/.test(storageKey)) {
    throw new Error('Invalid storage key');
  }
  return storageKey;
}

export async function savePrivateFile(
  buffer: Buffer,
  executor: DbExecutor = db,
  storageKeyOverride?: string
): Promise<string> {
  const storageKey = validateStorageKey(storageKeyOverride || `${uuidv4()}.bin`);
  await executor.insert(documentBlobs).values({
    storageKey,
    content: buffer,
    byteSize: buffer.length,
    createdAt: nowUtcIso(),
  });
  return storageKey;
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  const key = validateStorageKey(storageKey);
  const rows = await db
    .select({ content: documentBlobs.content })
    .from(documentBlobs)
    .where(eq(documentBlobs.storageKey, key))
    .limit(1);

  if (rows.length === 0 || !rows[0].content) {
    throw new Error('Stored document payload not found in cloud storage.');
  }

  return Buffer.isBuffer(rows[0].content) ? rows[0].content : Buffer.from(rows[0].content);
}

export async function deletePrivateFile(
  storageKey: string,
  executor: DbExecutor = db
): Promise<void> {
  const key = validateStorageKey(storageKey);
  await executor.delete(documentBlobs).where(eq(documentBlobs.storageKey, key));
}

export function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n/]/g, '_').trim() || 'document';
}
