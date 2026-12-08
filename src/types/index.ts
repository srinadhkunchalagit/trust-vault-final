export type PageKey =
  | 'dashboard'
  | 'my-documents'
  | 'access-control'
  | 'shared-files'
  | 'audit-trail';

export type AuthMode = 'login' | 'register' | 'change-password';

export interface User {
  userId: string;
  username: string;
  createdAt: string;
}

export interface MyDocument {
  documentId: string;
  documentName: string;
  originalFileName: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  previewable: boolean;
}

export interface MyDocumentsSharedItem {
  documentId: string;
  documentName: string;
  fileType: string;
  sharedDate: string;
  counterpartLabel: string;
  permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE' | 'MIXED';
  permissionLabel: string;
  relation: 'SHARED_BY_ME' | 'SHARED_WITH_ME';
  previewable: boolean;
}

export interface SharedDocumentSummary {
  documentId: string;
  documentName: string;
  fileType: string;
  uploadedAt: string;
}

export interface RegisteredUserSummary {
  userId: string;
  username: string;
  createdAt: string;
}

export interface UserAccessDocument {
  documentId: string;
  documentName: string;
  fileType: string;
  uploadedAt: string;
  permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE';
  accessStatus: 'GRANTED' | 'REVOKED' | null;
  updatedAt: string | null;
}

export interface AccessControlUser {
  userId: string;
  username: string;
  permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE';
  accessStatus?: 'GRANTED' | 'REVOKED' | null;
  updatedAt: string | null;
}

export interface SharedByMeEntry {
  permissionId: string;
  documentId: string;
  documentName: string;
  fileType: string;
  recipientId: string;
  recipientUsername: string;
  permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE';
  accessStatus: 'GRANTED' | 'REVOKED';
  sharedDate: string;
}

export interface SharedWithMeDocument {
  documentId: string;
  documentName: string;
  originalFileName: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  ownerUsername: string;
  permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE';
  sharedDate: string;
  previewable: boolean;
}

export interface AuditLogEntry {
  auditId: string;
  username: string;
  action: string;
  documentName: string | null;
  timestamp: string;
}

export interface DashboardData {
  stats: {
    totalUploaded: number;
    totalSharedByMe: number;
    totalSharedWithMe: number;
  };
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}
