import {
  customType,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const users = pgTable(
  'users',
  {
    userId: text('user_id').primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    username: text('username').notNull().unique(),
    usernameLower: text('username_lower').notNull().unique(),
    email: text('email'),
    passwordHash: text('password_hash').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_users_username_lower').on(table.usernameLower)]
);

export const sessions = pgTable(
  'sessions',
  {
    sessionId: text('session_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at').notNull(),
    revokedAt: text('revoked_at'),
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)]
);

export const documents = pgTable(
  'documents',
  {
    documentId: text('document_id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    documentName: text('document_name').notNull(),
    originalFileName: text('original_file_name').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    fileType: text('file_type').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    uploadedAt: text('uploaded_at').notNull(),
    deletedAt: text('deleted_at'),
    status: text('status').notNull().default('ACTIVE'),
  },
  (table) => [
    index('idx_documents_owner_status').on(table.ownerId, table.status),
    index('idx_documents_uploaded_at').on(table.uploadedAt),
  ]
);

export const documentBlobs = pgTable('document_blobs', {
  storageKey: text('storage_key').primaryKey(),
  content: bytea('content').notNull(),
  byteSize: integer('byte_size').notNull(),
  createdAt: text('created_at').notNull(),
});

export const documentPermissions = pgTable(
  'document_permissions',
  {
    permissionId: text('permission_id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.documentId, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    permissionType: text('permission_type').notNull(),
    previousPermission: text('previous_permission'),
    accessStatus: text('access_status').notNull(),
    grantedAt: text('granted_at'),
    revokedAt: text('revoked_at'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_permissions_doc_recipient').on(table.documentId, table.recipientId),
    index('idx_permissions_doc_id').on(table.documentId),
    index('idx_permissions_owner_id').on(table.ownerId),
    index('idx_permissions_recipient_status').on(table.recipientId, table.accessStatus),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    auditId: text('audit_id').primaryKey(),
    userId: text('user_id').notNull(),
    username: text('username').notNull(),
    action: text('action').notNull(),
    documentId: text('document_id'),
    documentName: text('document_name'),
    ownerId: text('owner_id'),
    timestamp: text('timestamp').notNull(),
  },
  (table) => [
    index('idx_audit_timestamp').on(table.timestamp),
    index('idx_audit_user_id').on(table.userId),
    index('idx_audit_username').on(table.username),
    index('idx_audit_document_id').on(table.documentId),
    index('idx_audit_owner_id').on(table.ownerId),
  ]
);
