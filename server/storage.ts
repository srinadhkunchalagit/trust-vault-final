import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

const DEFAULT_STORAGE_DIR = path.resolve(process.cwd(), 'storage', 'private');
export const PRIVATE_STORAGE_DIR =
  process.env.TRUSTVAULT_STORAGE_DIR && process.env.TRUSTVAULT_STORAGE_DIR.trim()
    ? path.resolve(process.env.TRUSTVAULT_STORAGE_DIR.trim())
    : DEFAULT_STORAGE_DIR;

fs.mkdirSync(PRIVATE_STORAGE_DIR, { recursive: true });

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

function resolvePrivatePath(storageKey: string): string {
  // Reject anything containing directory traversal or path separators
  if (!storageKey || !/^[a-zA-Z0-9_-]+\.bin$/.test(storageKey)) {
    throw new Error('Invalid storage key');
  }
  const resolved = path.resolve(PRIVATE_STORAGE_DIR, storageKey);
  if (!resolved.startsWith(PRIVATE_STORAGE_DIR + path.sep)) {
    throw new Error('Storage path traversal blocked');
  }
  return resolved;
}

export async function savePrivateFile(buffer: Buffer): Promise<string> {
  const storageKey = `${uuidv4()}.bin`;
  const targetPath = resolvePrivatePath(storageKey);
  await fs.promises.writeFile(targetPath, buffer, { mode: 0o600 });
  return storageKey;
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  const targetPath = resolvePrivatePath(storageKey);
  return fs.promises.readFile(targetPath);
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  const targetPath = resolvePrivatePath(storageKey);
  try {
    await fs.promises.unlink(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }
}

export function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n/]/g, '_').trim() || 'document';
}
