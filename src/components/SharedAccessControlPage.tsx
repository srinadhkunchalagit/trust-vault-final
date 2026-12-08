import { useEffect, useState } from 'react';
import {
  FileText,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type {
  AccessControlUser,
  RegisteredUserSummary,
  SharedByMeEntry,
  SharedDocumentSummary,
  UserAccessDocument,
} from '../types';

type SearchMode = 'by-document' | 'by-user' | null;
type GrantLevel = 'VIEW' | 'DOWNLOAD';

interface SharedAccessControlPageProps {
  refreshTrigger: number;
  onUpdated: () => void;
  onNotify: (type: 'success' | 'error', title: string, message?: string) => void;
}

export function SharedAccessControlPage({
  refreshTrigger,
  onUpdated,
  onNotify,
}: SharedAccessControlPageProps) {
  const [activeMode, setActiveMode] = useState<SearchMode>(null);

  // Initial overview: all shared document permissions by the currently logged-in owner
  const [overviewShares, setOverviewShares] = useState<SharedByMeEntry[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewGrantChoices, setOverviewGrantChoices] = useState<Record<string, GrantLevel>>({});

  // Left card: Manage Access by Document Name
  const [docSearch, setDocSearch] = useState('');
  const [docSuggestionsOpen, setDocSuggestionsOpen] = useState(false);
  const [sharedDocs, setSharedDocs] = useState<SharedDocumentSummary[]>([]);
  const [loadingSharedDocs, setLoadingSharedDocs] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [docRecipients, setDocRecipients] = useState<AccessControlUser[]>([]);
  const [selectedDocInfo, setSelectedDocInfo] = useState<{
    documentId: string;
    documentName: string;
    fileType: string;
  } | null>(null);
  const [loadingDocRecipients, setLoadingDocRecipients] = useState(false);
  const [byDocGrantChoices, setByDocGrantChoices] = useState<Record<string, GrantLevel>>({});

  // Right card: Manage Access by User Name
  const [userSearch, setUserSearch] = useState('');
  const [userSuggestionsOpen, setUserSuggestionsOpen] = useState(false);
  const [sharedRecipients, setSharedRecipients] = useState<RegisteredUserSummary[]>([]);
  const [loadingSharedRecipients, setLoadingSharedRecipients] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [userDocs, setUserDocs] = useState<UserAccessDocument[]>([]);
  const [selectedRecipientInfo, setSelectedRecipientInfo] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const [loadingUserDocs, setLoadingUserDocs] = useState(false);
  const [byUserGrantChoices, setByUserGrantChoices] = useState<Record<string, GrantLevel>>({});

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [localSyncTick, setLocalSyncTick] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const combinedTrigger = refreshTrigger + localSyncTick;

  // 0. Fetch all shared documents & recipients for initial display (when no selection is active)
  useEffect(() => {
    if (selectedDocId || selectedUserId) return;
    let active = true;
    setLoadingOverview(true);
    setError(null);

    apiRequest<{ shares: SharedByMeEntry[] }>('/api/documents/shared-by-me-list?permission=ALL')
      .then((res) => {
        if (!active) return;
        setOverviewShares(res.shares);
        setOverviewGrantChoices((prev) => {
          const next = { ...prev };
          for (const s of res.shares) {
            const key = `${s.documentId}:${s.recipientId}`;
            if (s.permissionType === 'VIEW' || s.permissionType === 'DOWNLOAD') {
              next[key] = s.permissionType;
            } else if (!next[key]) {
              next[key] = 'VIEW';
            }
          }
          return next;
        });
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load shared documents.');
        }
      })
      .finally(() => {
        if (active) setLoadingOverview(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDocId, selectedUserId, combinedTrigger]);

  // 1. Fetch searchable shared documents list for Manage Access by Document Name
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingSharedDocs(true);
      const params = new URLSearchParams();
      if (docSearch.trim()) params.set('search', docSearch.trim());

      apiRequest<{ documents: SharedDocumentSummary[] }>(
        `/api/documents/access-control/shared-documents?${params.toString()}`
      )
        .then((res) => {
          if (!active) return;
          setSharedDocs(res.documents);
          if (selectedDocId && !res.documents.some((d) => d.documentId === selectedDocId)) {
            setSelectedDocId('');
            setDocRecipients([]);
            setSelectedDocInfo(null);
            setActiveMode((prev) => (prev === 'by-document' ? null : prev));
          }
        })
        .catch((err) => {
          if (active) {
            setError(err instanceof ApiError ? err.message : 'Unable to load shared documents.');
          }
        })
        .finally(() => {
          if (active) setLoadingSharedDocs(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [docSearch, combinedTrigger]);

  // 2. Fetch searchable recipients list for Manage Access by User Name
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingSharedRecipients(true);
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set('search', userSearch.trim());

      apiRequest<{ users: RegisteredUserSummary[] }>(
        `/api/documents/access-control/shared-recipients?${params.toString()}`
      )
        .then((res) => {
          if (!active) return;
          setSharedRecipients(res.users);
          if (selectedUserId && !res.users.some((u) => u.userId === selectedUserId)) {
            setSelectedUserId('');
            setUserDocs([]);
            setSelectedRecipientInfo(null);
            setActiveMode((prev) => (prev === 'by-user' ? null : prev));
          }
        })
        .catch((err) => {
          if (active) {
            setError(err instanceof ApiError ? err.message : 'Unable to load shared recipients.');
          }
        })
        .finally(() => {
          if (active) setLoadingSharedRecipients(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userSearch, combinedTrigger]);

  // 3. Load recipients for the selected document ONLY (Manage Access by Document Name)
  useEffect(() => {
    if (activeMode !== 'by-document' || !selectedDocId) {
      setDocRecipients([]);
      setSelectedDocInfo(null);
      return;
    }

    let active = true;
    setLoadingDocRecipients(true);
    setError(null);

    apiRequest<{
      document: { documentId: string; documentName: string; fileType: string };
      recipients: AccessControlUser[];
    }>(`/api/documents/access-control/document/${encodeURIComponent(selectedDocId)}/recipients`)
      .then((res) => {
        if (!active) return;
        setSelectedDocInfo(res.document);
        setDocRecipients(res.recipients);
        setByDocGrantChoices((prev) => {
          const next = { ...prev };
          for (const r of res.recipients) {
            const key = `${selectedDocId}:${r.userId}`;
            if (r.permissionType === 'VIEW' || r.permissionType === 'DOWNLOAD') {
              next[key] = r.permissionType;
            } else if (!next[key]) {
              next[key] = 'VIEW';
            }
          }
          return next;
        });
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load document recipients.');
        }
      })
      .finally(() => {
        if (active) setLoadingDocRecipients(false);
      });

    return () => {
      active = false;
    };
  }, [activeMode, selectedDocId, combinedTrigger]);

  // 4. Load documents shared with the selected recipient ONLY (Manage Access by User Name)
  useEffect(() => {
    if (activeMode !== 'by-user' || !selectedUserId) {
      setUserDocs([]);
      setSelectedRecipientInfo(null);
      return;
    }

    let active = true;
    setLoadingUserDocs(true);
    setError(null);

    apiRequest<{
      recipient: { userId: string; username: string };
      documents: UserAccessDocument[];
    }>(`/api/documents/access-control/by-user/${encodeURIComponent(selectedUserId)}`)
      .then((res) => {
        if (!active) return;
        setSelectedRecipientInfo(res.recipient);
        setUserDocs(res.documents);
        setByUserGrantChoices((prev) => {
          const next = { ...prev };
          for (const d of res.documents) {
            const key = `${selectedUserId}:${d.documentId}`;
            if (d.permissionType === 'VIEW' || d.permissionType === 'DOWNLOAD') {
              next[key] = d.permissionType;
            } else if (!next[key]) {
              next[key] = 'VIEW';
            }
          }
          return next;
        });
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load documents for recipient.');
        }
      })
      .finally(() => {
        if (active) setLoadingUserDocs(false);
      });

    return () => {
      active = false;
    };
  }, [activeMode, selectedUserId, combinedTrigger]);

  const handleSelectDocument = (docId: string, docName?: string) => {
    setSelectedDocId(docId);
    setSelectedUserId('');
    setUserSearch('');
    setUserSuggestionsOpen(false);
    if (docId) {
      if (docName) setDocSearch(docName);
      setActiveMode('by-document');
    } else {
      setDocSearch('');
      setActiveMode(null);
    }
    setDocSuggestionsOpen(false);
  };

  const handleSelectUser = (userId: string, username?: string) => {
    setSelectedUserId(userId);
    setSelectedDocId('');
    setDocSearch('');
    setDocSuggestionsOpen(false);
    if (userId) {
      if (username) setUserSearch(username);
      setActiveMode('by-user');
    } else {
      setUserSearch('');
      setActiveMode(null);
    }
    setUserSuggestionsOpen(false);
  };

  const permissionLabel = (perm: 'VIEW' | 'DOWNLOAD' | 'NONE') => {
    if (perm === 'VIEW') return 'View Only';
    if (perm === 'DOWNLOAD') return 'Download';
    return 'No Access';
  };

  const applyPermissionChange = async (params: {
    key: string;
    documentId: string;
    documentName: string;
    recipientId: string;
    recipientUsername: string;
    permissionType: 'VIEW' | 'DOWNLOAD' | 'NONE';
  }) => {
    if (busyKey) return;
    setBusyKey(params.key);
    setError(null);

    try {
      await apiRequest(`/api/documents/access-control/${encodeURIComponent(params.documentId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          recipientId: params.recipientId,
          permissionType: params.permissionType,
        }),
      });

      onNotify(
        'success',
        params.permissionType === 'NONE' ? 'Access revoked' : 'Access granted',
        params.permissionType === 'NONE'
          ? `${params.recipientUsername} no longer has access to "${params.documentName}".`
          : `${params.recipientUsername} granted ${permissionLabel(params.permissionType)} access to "${params.documentName}".`
      );
      setLocalSyncTick((n) => n + 1);
      onUpdated();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to update permission.';
      setError(msg);
      onNotify('error', 'Update failed', msg);
    } finally {
      setBusyKey(null);
    }
  };

  const grantButtonClass = (isGranted: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 text-[#111827] ${
      isGranted
        ? 'border-2 border-[#539188] bg-[#DDF2EE] shadow-xs'
        : 'border border-[#D0D5DD] bg-[#F7F9FC] hover:bg-[#EEF2F6]'
    }`;

  const revokeButtonClass = (isRevoked: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 text-[#111827] ${
      isRevoked
        ? 'border-2 border-[#D97770] bg-[#FDECEC] shadow-xs'
        : 'border border-[#D0D5DD] bg-[#F7F9FC] hover:bg-[#EEF2F6]'
    }`;

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
          {error}
        </div>
      )}

      {/* Top Row: Two Separate Side-by-Side Search Options */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left Card: Manage Access by Document Name */}
        <section
          className={`bg-[#FFFFFF] rounded-xl p-5 space-y-3 border transition-colors overflow-visible ${
            activeMode === 'by-document' ? 'border-[#6B91C9] ring-1 ring-[#6B91C9]/20' : 'border-[#E4E7EC]'
          }`}
        >
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#6B91C9]" />
            <h2 className="font-display text-base font-semibold text-[#1D2939]">
              Manage Access by Document Name
            </h2>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search shared documents by name"
              value={docSearch}
              onFocus={() => {
                if (docSearch.trim()) setDocSuggestionsOpen(true);
              }}
              onBlur={() => {
                setTimeout(() => setDocSuggestionsOpen(false), 120);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setDocSuggestionsOpen(false);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setDocSearch(val);
                setDocSuggestionsOpen(val.trim().length > 0);
                if (!val.trim() && selectedDocId) {
                  setSelectedDocId('');
                  setActiveMode(null);
                }
              }}
              placeholder="Search by document name..."
              className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-8 py-2 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
            {docSearch && (
              <button
                type="button"
                aria-label="Clear document search"
                onClick={() => handleSelectDocument('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#667085] hover:text-[#1D2939] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {docSuggestionsOpen && docSearch.trim().length >= 1 && (
              <div
                role="listbox"
                aria-label="Shared document suggestions"
                className="absolute z-30 left-0 right-0 mt-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg shadow-lg max-h-56 overflow-y-auto"
              >
                {loadingSharedDocs ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">Searching...</div>
                ) : sharedDocs.length === 0 ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">
                    No matching shared documents found
                  </div>
                ) : (
                  sharedDocs.map((doc) => (
                    <button
                      key={doc.documentId}
                      type="button"
                      role="option"
                      aria-selected={selectedDocId === doc.documentId}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectDocument(doc.documentId, doc.documentName);
                      }}
                      className="w-full text-left px-3.5 py-2 text-sm text-[#1D2939] hover:bg-[#EEF3FB] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate font-medium">{doc.documentName}</span>
                      <span className="text-[11px] font-mono-tabular text-[#667085] shrink-0">
                        {doc.fileType}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div>
            {loadingSharedDocs ? (
              <div className="h-10 rounded-lg bg-[#F7F9FC] animate-pulse" />
            ) : (
              <select
                aria-label="Select shared document"
                value={selectedDocId}
                onChange={(e) => {
                  const id = e.target.value;
                  const chosen = sharedDocs.find((d) => d.documentId === id);
                  handleSelectDocument(id, chosen?.documentName);
                }}
                className="w-full rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2.5 text-sm text-[#1D2939] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
              >
                <option value="">
                  {sharedDocs.length === 0
                    ? docSearch.trim()
                      ? 'No matching shared documents found'
                      : 'No shared documents available'
                    : 'All shared documents (or select one)...'}
                </option>
                {sharedDocs.map((doc) => (
                  <option key={doc.documentId} value={doc.documentId}>
                    {doc.documentName} ({doc.fileType})
                  </option>
                ))}
              </select>
            )}
          </div>
        </section>

        {/* Right Card: Manage Access by User Name */}
        <section
          className={`bg-[#FFFFFF] rounded-xl p-5 space-y-3 border transition-colors overflow-visible ${
            activeMode === 'by-user' ? 'border-[#6B91C9] ring-1 ring-[#6B91C9]/20' : 'border-[#E4E7EC]'
          }`}
        >
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#6B91C9]" />
            <h2 className="font-display text-base font-semibold text-[#1D2939]">
              Manage Access by User Name
            </h2>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search recipients by username"
              value={userSearch}
              onFocus={() => {
                if (userSearch.trim()) setUserSuggestionsOpen(true);
              }}
              onBlur={() => {
                setTimeout(() => setUserSuggestionsOpen(false), 120);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setUserSuggestionsOpen(false);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setUserSearch(val);
                setUserSuggestionsOpen(val.trim().length > 0);
                if (!val.trim() && selectedUserId) {
                  setSelectedUserId('');
                  setActiveMode(null);
                }
              }}
              placeholder="Search by recipient username..."
              className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-8 py-2 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
            {userSearch && (
              <button
                type="button"
                aria-label="Clear recipient search"
                onClick={() => handleSelectUser('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#667085] hover:text-[#1D2939] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {userSuggestionsOpen && userSearch.trim().length >= 1 && (
              <div
                role="listbox"
                aria-label="Recipient username suggestions"
                className="absolute z-30 left-0 right-0 mt-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg shadow-lg max-h-56 overflow-y-auto"
              >
                {loadingSharedRecipients ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">Searching...</div>
                ) : sharedRecipients.length === 0 ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">
                    No matching recipients found
                  </div>
                ) : (
                  sharedRecipients.map((u) => (
                    <button
                      key={u.userId}
                      type="button"
                      role="option"
                      aria-selected={selectedUserId === u.userId}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectUser(u.userId, u.username);
                      }}
                      className="w-full text-left px-3.5 py-2 text-sm text-[#1D2939] hover:bg-[#EEF3FB] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate font-medium">{u.username}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div>
            {loadingSharedRecipients ? (
              <div className="h-10 rounded-lg bg-[#F7F9FC] animate-pulse" />
            ) : (
              <select
                aria-label="Select shared recipient"
                value={selectedUserId}
                onChange={(e) => {
                  const id = e.target.value;
                  const chosen = sharedRecipients.find((u) => u.userId === id);
                  handleSelectUser(id, chosen?.username);
                }}
                className="w-full rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2.5 text-sm text-[#1D2939] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
              >
                <option value="">
                  {sharedRecipients.length === 0
                    ? userSearch.trim()
                      ? 'No matching recipients found'
                      : 'No shared recipients available'
                    : 'All shared recipients (or select one)...'}
                </option>
                {sharedRecipients.map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.username}
                  </option>
                ))}
              </select>
            )}
          </div>
        </section>
      </div>

      {/* Results Area: Filtered by selected document OR selected user, or Initial Full Overview */}
      {activeMode === 'by-document' && selectedDocId ? (
        <section className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#6B91C9]" />
              <div>
                <h3 className="font-display text-base font-semibold text-[#1D2939]">
                  {selectedDocInfo
                    ? `Recipients · ${selectedDocInfo.documentName}`
                    : 'Document Recipients'}
                </h3>
                <p className="text-xs text-[#667085]">
                  Showing only recipients to whom this document has been shared.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectDocument('')}
              className="text-xs font-semibold text-[#537AB5] hover:underline self-start sm:self-auto cursor-pointer"
            >
              Show All Shared Documents
            </button>
          </div>

          {loadingDocRecipients ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : docRecipients.length === 0 ? (
            <div className="p-10 text-center">
              <Users className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">No recipients found</p>
              <p className="mt-1 text-xs text-[#667085]">
                This document currently has no shared recipients.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                    <th className="py-3 px-6">Document Name</th>
                    <th className="py-3 px-4">Recipient Username</th>
                    <th className="py-3 px-4">Current Access Status</th>
                    <th className="py-3 px-6 text-right">Manage Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-sm">
                  {docRecipients.map((r) => {
                    const rowKey = `by-doc:${selectedDocId}:${r.userId}`;
                    const grantChoice = byDocGrantChoices[`${selectedDocId}:${r.userId}`] || 'VIEW';
                    const isGranted =
                      r.accessStatus === 'GRANTED' &&
                      (r.permissionType === 'VIEW' || r.permissionType === 'DOWNLOAD');
                    const isRevoked = r.accessStatus === 'REVOKED';
                    const isBusy = busyKey === rowKey;

                    return (
                      <tr key={r.userId} className="hover:bg-[#F7F9FC]/60 transition-colors">
                        <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                          {selectedDocInfo?.documentName || ''}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-[#344054]">{r.username}</td>
                        <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              r.permissionType === 'VIEW'
                                ? 'text-[#16A34A]'
                                : r.permissionType === 'DOWNLOAD'
                                  ? 'text-[#537AB5]'
                                  : 'text-[#D92D20]'
                            }
                          >
                            {permissionLabel(r.permissionType)}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <select
                              aria-label={`Permission level for ${r.username}`}
                              value={grantChoice}
                              disabled={Boolean(busyKey)}
                              onChange={(e) =>
                                setByDocGrantChoices((prev) => ({
                                  ...prev,
                                  [`${selectedDocId}:${r.userId}`]: e.target.value as GrantLevel,
                                }))
                              }
                              className="rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] focus:outline-none focus:border-[#6B91C9]"
                            >
                              <option value="VIEW">View Only</option>
                              <option value="DOWNLOAD">Download</option>
                            </select>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isGranted}
                              onClick={() =>
                                selectedDocInfo &&
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: selectedDocInfo.documentId,
                                  documentName: selectedDocInfo.documentName,
                                  recipientId: r.userId,
                                  recipientUsername: r.username,
                                  permissionType: grantChoice,
                                })
                              }
                              className={grantButtonClass(isGranted)}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Saving...' : 'Grant'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isRevoked}
                              onClick={() =>
                                selectedDocInfo &&
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: selectedDocInfo.documentId,
                                  documentName: selectedDocInfo.documentName,
                                  recipientId: r.userId,
                                  recipientUsername: r.username,
                                  permissionType: 'NONE',
                                })
                              }
                              className={revokeButtonClass(isRevoked)}
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : activeMode === 'by-user' && selectedUserId ? (
        <section className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#6B91C9]" />
              <div>
                <h3 className="font-display text-base font-semibold text-[#1D2939]">
                  {selectedRecipientInfo
                    ? `Shared Documents · ${selectedRecipientInfo.username}`
                    : 'Documents Shared with Recipient'}
                </h3>
                <p className="text-xs text-[#667085]">
                  Showing only documents you have shared with this recipient.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectUser('')}
              className="text-xs font-semibold text-[#537AB5] hover:underline self-start sm:self-auto cursor-pointer"
            >
              Show All Shared Documents
            </button>
          </div>

          {loadingUserDocs ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : userDocs.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">No shared documents found</p>
              <p className="mt-1 text-xs text-[#667085]">
                No documents are currently shared with this user.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                    <th className="py-3 px-6">Document Name</th>
                    <th className="py-3 px-4">Recipient Username</th>
                    <th className="py-3 px-4">Current Access Status</th>
                    <th className="py-3 px-6 text-right">Manage Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-sm">
                  {userDocs.map((doc) => {
                    const rowKey = `by-user:${selectedUserId}:${doc.documentId}`;
                    const grantChoice = byUserGrantChoices[`${selectedUserId}:${doc.documentId}`] || 'VIEW';
                    const isGranted =
                      doc.accessStatus === 'GRANTED' &&
                      (doc.permissionType === 'VIEW' || doc.permissionType === 'DOWNLOAD');
                    const isRevoked = doc.accessStatus === 'REVOKED';
                    const isBusy = busyKey === rowKey;

                    return (
                      <tr key={doc.documentId} className="hover:bg-[#F7F9FC]/60 transition-colors">
                        <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                          {doc.documentName}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-[#344054]">
                          {selectedRecipientInfo?.username || ''}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              doc.permissionType === 'VIEW'
                                ? 'text-[#16A34A]'
                                : doc.permissionType === 'DOWNLOAD'
                                  ? 'text-[#537AB5]'
                                  : 'text-[#D92D20]'
                            }
                          >
                            {permissionLabel(doc.permissionType)}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <select
                              aria-label={`Permission level for ${doc.documentName}`}
                              value={grantChoice}
                              disabled={Boolean(busyKey)}
                              onChange={(e) =>
                                setByUserGrantChoices((prev) => ({
                                  ...prev,
                                  [`${selectedUserId}:${doc.documentId}`]: e.target.value as GrantLevel,
                                }))
                              }
                              className="rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] focus:outline-none focus:border-[#6B91C9]"
                            >
                              <option value="VIEW">View Only</option>
                              <option value="DOWNLOAD">Download</option>
                            </select>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isGranted}
                              onClick={() =>
                                selectedRecipientInfo &&
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: doc.documentId,
                                  documentName: doc.documentName,
                                  recipientId: selectedRecipientInfo.userId,
                                  recipientUsername: selectedRecipientInfo.username,
                                  permissionType: grantChoice,
                                })
                              }
                              className={grantButtonClass(isGranted)}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Saving...' : 'Grant'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isRevoked}
                              onClick={() =>
                                selectedRecipientInfo &&
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: doc.documentId,
                                  documentName: doc.documentName,
                                  recipientId: selectedRecipientInfo.userId,
                                  recipientUsername: selectedRecipientInfo.username,
                                  permissionType: 'NONE',
                                })
                              }
                              className={revokeButtonClass(isRevoked)}
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* Initial Page Display: All documents shared by the currently logged-in user */
        <section className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#6B91C9]" />
              <div>
                <h3 className="font-display text-base font-semibold text-[#1D2939]">
                  Shared Documents Access
                </h3>
                <p className="text-xs text-[#667085]">
                  Showing all documents you have shared and their current recipient access permissions.
                </p>
              </div>
            </div>
            <span className="text-xs text-[#667085] whitespace-nowrap">
              {overviewShares.length} {overviewShares.length === 1 ? 'record' : 'records'}
            </span>
          </div>

          {loadingOverview ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : overviewShares.length === 0 ? (
            <div className="p-10 text-center">
              <Shield className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">No shared documents yet</p>
              <p className="mt-1 text-xs text-[#667085]">
                Share a document from My Uploaded Documents to manage recipient permissions here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                    <th className="py-3 px-6">Document Name</th>
                    <th className="py-3 px-4">Recipient Name</th>
                    <th className="py-3 px-4">Current Access Status</th>
                    <th className="py-3 px-6 text-right">Manage Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-sm">
                  {overviewShares.map((s) => {
                    const rowKey = `overview:${s.documentId}:${s.recipientId}`;
                    const grantChoice =
                      overviewGrantChoices[`${s.documentId}:${s.recipientId}`] || 'VIEW';
                    const isGranted =
                      s.accessStatus === 'GRANTED' &&
                      (s.permissionType === 'VIEW' || s.permissionType === 'DOWNLOAD');
                    const isRevoked = s.accessStatus === 'REVOKED';
                    const isBusy = busyKey === rowKey;

                    return (
                      <tr key={s.permissionId} className="hover:bg-[#F7F9FC]/60 transition-colors">
                        <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                          {s.documentName}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-[#344054]">
                          {s.recipientUsername}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              s.permissionType === 'VIEW'
                                ? 'text-[#16A34A]'
                                : s.permissionType === 'DOWNLOAD'
                                  ? 'text-[#537AB5]'
                                  : 'text-[#D92D20]'
                            }
                          >
                            {permissionLabel(s.permissionType)}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <select
                              aria-label={`Permission level for ${s.documentName} and ${s.recipientUsername}`}
                              value={grantChoice}
                              disabled={Boolean(busyKey)}
                              onChange={(e) =>
                                setOverviewGrantChoices((prev) => ({
                                  ...prev,
                                  [`${s.documentId}:${s.recipientId}`]: e.target.value as GrantLevel,
                                }))
                              }
                              className="rounded-lg border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] focus:outline-none focus:border-[#6B91C9]"
                            >
                              <option value="VIEW">View Only</option>
                              <option value="DOWNLOAD">Download</option>
                            </select>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isGranted}
                              onClick={() =>
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: s.documentId,
                                  documentName: s.documentName,
                                  recipientId: s.recipientId,
                                  recipientUsername: s.recipientUsername,
                                  permissionType: grantChoice,
                                })
                              }
                              className={grantButtonClass(isGranted)}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Saving...' : 'Grant'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              aria-pressed={isRevoked}
                              onClick={() =>
                                applyPermissionChange({
                                  key: rowKey,
                                  documentId: s.documentId,
                                  documentName: s.documentName,
                                  recipientId: s.recipientId,
                                  recipientUsername: s.recipientUsername,
                                  permissionType: 'NONE',
                                })
                              }
                              className={revokeButtonClass(isRevoked)}
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
