import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'trustvault.db');
const dbPath =
  process.env.TRUSTVAULT_DB_PATH && process.env.TRUSTVAULT_DB_PATH.trim()
    ? path.resolve(process.env.TRUSTVAULT_DB_PATH.trim())
    : DEFAULT_DB_PATH;

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

// Configure WAL and strict foreign keys
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

// Create schema and indexes
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    username_lower TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS documents (
    document_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    document_name TEXT NOT NULL,
    original_file_name TEXT NOT NULL,
    storage_key TEXT NOT NULL UNIQUE,
    file_type TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    uploaded_at TEXT NOT NULL,
    deleted_at TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DELETED')),
    FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS document_permissions (
    permission_id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    recipient_id TEXT NOT NULL,
    permission_type TEXT NOT NULL CHECK (permission_type IN ('VIEW', 'DOWNLOAD', 'NONE')),
    previous_permission TEXT CHECK (previous_permission IN ('VIEW', 'DOWNLOAD', 'NONE') OR previous_permission IS NULL),
    access_status TEXT NOT NULL CHECK (access_status IN ('GRANTED', 'REVOKED')),
    granted_at TEXT,
    revoked_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE (document_id, recipient_id),
    FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (recipient_id) REFERENCES users(user_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    action TEXT NOT NULL,
    document_id TEXT,
    document_name TEXT,
    owner_id TEXT,
    timestamp TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users(username_lower);
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_documents_owner_status ON documents(owner_id, status);
  CREATE INDEX IF NOT EXISTS idx_documents_uploaded_at ON documents(uploaded_at DESC);
  CREATE INDEX IF NOT EXISTS idx_permissions_doc_id ON document_permissions(document_id);
  CREATE INDEX IF NOT EXISTS idx_permissions_owner_id ON document_permissions(owner_id);
  CREATE INDEX IF NOT EXISTS idx_permissions_recipient_status ON document_permissions(recipient_id, access_status);
  CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_user_id ON audit_logs(user_id);
  CREATE INDEX IF NOT EXISTS idx_audit_username ON audit_logs(username);
  CREATE INDEX IF NOT EXISTS idx_audit_document_id ON audit_logs(document_id);
`);

// Migrate existing audit_logs table if document_name or owner_id column was absent
const auditColumns = db.prepare(`PRAGMA table_info(audit_logs)`).all() as Array<{ name: string }>;
if (!auditColumns.some((col) => col.name === 'document_name')) {
  db.exec(`ALTER TABLE audit_logs ADD COLUMN document_name TEXT`);
  db.exec(`
    UPDATE audit_logs
    SET document_name = (
      SELECT d.document_name FROM documents d WHERE d.document_id = audit_logs.document_id
    )
    WHERE document_id IS NOT NULL AND document_name IS NULL
  `);
}
if (!auditColumns.some((col) => col.name === 'owner_id')) {
  db.exec(`ALTER TABLE audit_logs ADD COLUMN owner_id TEXT`);
  db.exec(`
    UPDATE audit_logs
    SET owner_id = (
      SELECT d.owner_id FROM documents d WHERE d.document_id = audit_logs.document_id
    )
    WHERE document_id IS NOT NULL AND owner_id IS NULL
  `);
}
db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_owner_id ON audit_logs(owner_id)`);

export function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already rolled back
    }
    throw err;
  }
}

export function nowUtcIso(): string {
  return new Date().toISOString();
}
