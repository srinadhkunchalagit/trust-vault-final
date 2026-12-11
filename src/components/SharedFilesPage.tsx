import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileUser,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, formatLocalDate } from '../lib/api';
import type { SharedByMeEntry, SharedWithMeDocument } from '../types';

export type SharedDocumentsTab = 'shared-by-me' | 'shared-with-me';
type PermissionFilter = 'ALL' | 'VIEW' | 'DOWNLOAD' | 'NONE';

interface DeleteConfirmTarget {
  mode: 'SHARED_BY_ME' | 'SHARED_WITH_ME';
  documentId: string;
  documentName: string;
}

export interface SharedDocumentsViewProps {
  refreshTrigger: number;
  initialTab?: SharedDocumentsTab;
  controlledTab?: SharedDocumentsTab;
  onTabChange?: (tab: SharedDocumentsTab) => void;
  hideTabSwitcher?: boolean;
  onView: (documentId: string) => void;
  onDownload: (documentId: string, fileName: string) => void;
  onDeleted?: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ key: PermissionFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'VIEW', label: 'View Only' },
  { key: 'DOWNLOAD', label: 'Download' },
];

export function SharedDocumentsView({
  refreshTrigger,
  initialTab = 'shared-by-me',
  controlledTab,
  onTabChange,
  hideTabSwitcher = false,
  onView,
  onDownload,
  onDeleted,
  onNotify,
}: SharedDocumentsViewProps) {
  const [internalTab, setInternalTab] = useState<SharedDocumentsTab>(initialTab);
  const activeTab = controlledTab ?? internalTab;

  const setActiveTab = (next: SharedDocumentsTab) => {
    if (!controlledTab) setInternalTab(next);
    onTabChange?.(next);
  };

  // Shared by Me state
  const [sharedByMeFilter, setSharedByMeFilter] = useState<PermissionFilter>('ALL');
  const [sharedByMeSearch, setSharedByMeSearch] = useState('');
  const [byMeSuggestionsOpen, setByMeSuggestionsOpen] = useState(false);
  const [sharedByMe, setSharedByMe] = useState<SharedByMeEntry[]>([]);
  const [loadingByMe, setLoadingByMe] = useState(true);
  const [byMeError, setByMeError] = useState<string | null>(null);

  // Shared with Me state
  const [sharedWithMeFilter, setSharedWithMeFilter] = useState<PermissionFilter>('ALL');
  const [sharedWithMeSearch, setSharedWithMeSearch] = useState('');
  const [withMeSuggestionsOpen, setWithMeSuggestionsOpen] = useState(false);
  const [sharedWithMe, setSharedWithMe] = useState<SharedWithMeDocument[]>([]);
  const [loadingWithMe, setLoadingWithMe] = useState(true);
  const [withMeError, setWithMeError] = useState<string | null>(null);

  // Single Delete Confirmation modal state
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<DeleteConfirmTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [localReload, setLocalReload] = useState(0);

  const combinedRefresh = refreshTrigger + localReload;

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingByMe(true);
      setByMeError(null);
      const params = new URLSearchParams();
      params.set('permission', sharedByMeFilter);
      if (sharedByMeSearch.trim()) params.set('search', sharedByMeSearch.trim());

      apiRequest<{ shares: SharedByMeEntry[] }>(
        `/api/documents/shared-by-me-list?${params.toString()}`
      )
        .then((res) => {
          if (active) setSharedByMe(res.shares);
        })
        .catch((err) => {
          if (active) {
            setByMeError(
              err instanceof ApiError ? err.message : 'Unable to load documents shared by you.'
            );
          }
        })
        .finally(() => {
          if (active) setLoadingByMe(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [sharedByMeFilter, sharedByMeSearch, combinedRefresh]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingWithMe(true);
      setWithMeError(null);
      const params = new URLSearchParams();
      params.set('permission', sharedWithMeFilter);
      if (sharedWithMeSearch.trim()) params.set('search', sharedWithMeSearch.trim());

      apiRequest<{ documents: SharedWithMeDocument[] }>(
        `/api/documents/shared-with-me?${params.toString()}`
      )
        .then((res) => {
          if (active) setSharedWithMe(res.documents);
        })
        .catch((err) => {
          if (active) {
            setWithMeError(
              err instanceof ApiError ? err.message : 'Unable to load documents shared with you.'
            );
          }
        })
        .finally(() => {
          if (active) setLoadingWithMe(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [sharedWithMeFilter, sharedWithMeSearch, combinedRefresh]);

  const byMeSuggestions = useMemo(() => {
    if (!sharedByMeSearch.trim()) return [];
    const seen = new Set<string>();
    const list: SharedByMeEntry[] = [];
    for (const s of sharedByMe) {
      const key = s.documentName.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(s);
      }
    }
    return list;
  }, [sharedByMe, sharedByMeSearch]);

  const withMeSuggestions = useMemo(() => {
    if (!sharedWithMeSearch.trim()) return [];
    const seen = new Set<string>();
    const list: SharedWithMeDocument[] = [];
    for (const d of sharedWithMe) {
      const key = d.documentName.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(d);
      }
    }
    return list;
  }, [sharedWithMe, sharedWithMeSearch]);

  const permissionText = (perm: 'VIEW' | 'DOWNLOAD' | 'NONE') => {
    if (perm === 'VIEW') return 'View Only';
    if (perm === 'DOWNLOAD') return 'Download';
    return 'Revoked';
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget || deleting) return;
    const target = confirmDeleteTarget;
    setDeleting(true);

    try {
      const endpoint =
        target.mode === 'SHARED_BY_ME'
          ? `/api/documents/${encodeURIComponent(target.documentId)}`
          : `/api/documents/shared-with-me/${encodeURIComponent(target.documentId)}`;

      await apiRequest(endpoint, { method: 'DELETE' });

      setConfirmDeleteTarget(null);
      if (target.mode === 'SHARED_BY_ME') {
        setSharedByMe((prev) => prev.filter((item) => item.documentId !== target.documentId));
        onNotify?.(
          'success',
          'Document deleted',
          `"${target.documentName}" has been permanently deleted across TrustVault.`
        );
      } else {
        setSharedWithMe((prev) => prev.filter((item) => item.documentId !== target.documentId));
        onNotify?.(
          'success',
          'Shared access removed',
          `"${target.documentName}" was removed from your Shared with Me list.`
        );
      }
      setLocalReload((n) => n + 1);
      onDeleted?.();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to delete document.';
      onNotify?.('error', 'Delete failed', msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Combined Tab Switcher */}
      {!hideTabSwitcher && (
        <div className="flex flex-wrap items-center gap-2 bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-2 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('shared-by-me')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'shared-by-me'
                ? 'bg-[#6B91C9] text-white shadow-xs'
                : 'text-[#475467] hover:bg-[#F7F9FC] hover:text-[#1D2939]'
            }`}
          >
            <FileUser className="w-4 h-4" />
            <span>Shared by Me</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('shared-with-me')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'shared-with-me'
                ? 'bg-[#6B91C9] text-white shadow-xs'
                : 'text-[#475467] hover:bg-[#F7F9FC] hover:text-[#1D2939]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Shared with Me</span>
          </button>
        </div>
      )}

      {/* Tab 1: Shared with Me */}
      {activeTab === 'shared-with-me' && (
        <section className="w-full bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-visible">
          <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#3F7A72]" />
              <h2 className="font-display text-base font-semibold text-[#1D2939]">
                Shared with Me
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Search Shared with Me documents"
                  value={sharedWithMeSearch}
                  onFocus={() => {
                    if (sharedWithMeSearch.trim()) setWithMeSuggestionsOpen(true);
                  }}
                  onBlur={() => {
                    setTimeout(() => setWithMeSuggestionsOpen(false), 120);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setWithMeSuggestionsOpen(false);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSharedWithMeSearch(val);
                    setWithMeSuggestionsOpen(val.trim().length > 0);
                  }}
                  placeholder="Search by document name..."
                  className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-8 py-1.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
                />
                {sharedWithMeSearch && (
                  <button
                    type="button"
                    aria-label="Clear Shared with Me search"
                    onClick={() => {
                      setSharedWithMeSearch('');
                      setWithMeSuggestionsOpen(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#667085] hover:text-[#1D2939] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {withMeSuggestionsOpen && sharedWithMeSearch.trim().length >= 1 && (
                  <div
                    role="listbox"
                    aria-label="Shared with Me suggestions"
                    className="absolute z-30 left-0 right-0 mt-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg shadow-lg max-h-56 overflow-y-auto"
                  >
                    {loadingWithMe ? (
                      <div className="px-3.5 py-2.5 text-xs text-[#667085]">Searching...</div>
                    ) : withMeSuggestions.length === 0 ? (
                      <div className="px-3.5 py-2.5 text-xs text-[#667085]">
                        No matching shared documents
                      </div>
                    ) : (
                      withMeSuggestions.map((d) => (
                        <button
                          key={d.documentId}
                          type="button"
                          role="option"
                          aria-selected={
                            sharedWithMeSearch.toLowerCase() === d.documentName.toLowerCase()
                          }
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSharedWithMeSearch(d.documentName);
                            setWithMeSuggestionsOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2 text-sm text-[#1D2939] hover:bg-[#EEF3FB] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate font-medium">{d.documentName}</span>
                          <span className="text-[11px] font-mono-tabular text-[#667085] shrink-0">
                            {permissionText(d.permissionType)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div
                role="group"
                aria-label="Filter documents shared with me by permission"
                className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F9FC] border border-[#E4E7EC] rounded-lg self-start sm:self-auto"
              >
                {FILTER_OPTIONS.map((f) => {
                  const active = sharedWithMeFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setSharedWithMeFilter(f.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#6B91C9] text-white font-semibold shadow-xs'
                          : 'text-[#475467] hover:text-[#1D2939]'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {withMeError && (
            <div className="m-4 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
              {withMeError}
            </div>
          )}

          {loadingWithMe ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : sharedWithMe.length === 0 ? (
            <div className="p-12 text-center">
              <Users className="w-9 h-9 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">
                {sharedWithMeSearch.trim()
                  ? 'No matching shared documents found'
                  : sharedWithMeFilter === 'ALL'
                    ? 'No documents shared with you'
                    : `No shared documents with ${permissionText(sharedWithMeFilter)} permission`}
              </p>
              <p className="mt-1 text-xs text-[#667085]">
                {sharedWithMeSearch.trim()
                  ? 'Clear the search input or adjust your permission filter.'
                  : 'Documents shared with your account by other registered users will appear here.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                    <th className="py-3 px-6">Document Name</th>
                    <th className="py-3 px-4">Shared By</th>
                    <th className="py-3 px-4">Date Shared</th>
                    <th className="py-3 px-4">Current Permission</th>
                    <th className="py-3 px-6 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-sm">
                  {sharedWithMe.map((doc) => (
                    <tr key={doc.documentId} className="hover:bg-[#F7F9FC]/70 transition-colors">
                      <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                        {doc.permissionType === 'VIEW' || doc.permissionType === 'DOWNLOAD' ? (
                          <button
                            type="button"
                            onClick={() => onView(doc.documentId)}
                            className="text-left hover:text-[#537AB5] hover:underline cursor-pointer"
                          >
                            {doc.documentName}
                          </button>
                        ) : (
                          <span>{doc.documentName}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-[#344054] whitespace-nowrap">
                        {doc.ownerUsername}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-xs text-[#667085] whitespace-nowrap">
                        {formatLocalDate(doc.sharedDate)}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                        {doc.permissionType === 'VIEW' ? (
                          <span className="text-[#16A34A]">View Only</span>
                        ) : doc.permissionType === 'DOWNLOAD' ? (
                          <span className="text-[#537AB5]">Download</span>
                        ) : (
                          <span className="text-[#D92D20]">Revoked</span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {doc.permissionType === 'VIEW' && (
                            <button
                              type="button"
                              onClick={() => onView(doc.documentId)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                          )}
                          {doc.permissionType === 'DOWNLOAD' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onView(doc.documentId)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDownload(doc.documentId, doc.originalFileName)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={deleting || Boolean(confirmDeleteTarget)}
                            onClick={() =>
                              setConfirmDeleteTarget({
                                mode: 'SHARED_WITH_ME',
                                documentId: doc.documentId,
                                documentName: doc.documentName,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FEE4E2] disabled:opacity-50 text-[#B42318] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Shared by Me */}
      {activeTab === 'shared-by-me' && (
        <section className="w-full bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-visible">
          <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileUser className="w-4 h-4 text-[#6B91C9]" />
              <h2 className="font-display text-base font-semibold text-[#1D2939]">
                Shared by Me
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Search Shared by Me documents"
                  value={sharedByMeSearch}
                  onFocus={() => {
                    if (sharedByMeSearch.trim()) setByMeSuggestionsOpen(true);
                  }}
                  onBlur={() => {
                    setTimeout(() => setByMeSuggestionsOpen(false), 120);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setByMeSuggestionsOpen(false);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSharedByMeSearch(val);
                    setByMeSuggestionsOpen(val.trim().length > 0);
                  }}
                  placeholder="Search by document name..."
                  className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-8 py-1.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
                />
                {sharedByMeSearch && (
                  <button
                    type="button"
                    aria-label="Clear Shared by Me search"
                    onClick={() => {
                      setSharedByMeSearch('');
                      setByMeSuggestionsOpen(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#667085] hover:text-[#1D2939] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {byMeSuggestionsOpen && sharedByMeSearch.trim().length >= 1 && (
                  <div
                    role="listbox"
                    aria-label="Shared by Me suggestions"
                    className="absolute z-30 left-0 right-0 mt-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg shadow-lg max-h-56 overflow-y-auto"
                  >
                    {loadingByMe ? (
                      <div className="px-3.5 py-2.5 text-xs text-[#667085]">Searching...</div>
                    ) : byMeSuggestions.length === 0 ? (
                      <div className="px-3.5 py-2.5 text-xs text-[#667085]">
                        No matching shared documents
                      </div>
                    ) : (
                      byMeSuggestions.map((s) => (
                        <button
                          key={s.permissionId}
                          type="button"
                          role="option"
                          aria-selected={
                            sharedByMeSearch.toLowerCase() === s.documentName.toLowerCase()
                          }
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setSharedByMeSearch(s.documentName);
                            setByMeSuggestionsOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2 text-sm text-[#1D2939] hover:bg-[#EEF3FB] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate font-medium">{s.documentName}</span>
                          <span className="text-[11px] font-mono-tabular text-[#667085] shrink-0">
                            {permissionText(s.permissionType)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div
                role="group"
                aria-label="Filter documents shared by me by permission"
                className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F9FC] border border-[#E4E7EC] rounded-lg self-start sm:self-auto"
              >
                {FILTER_OPTIONS.map((f) => {
                  const active = sharedByMeFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setSharedByMeFilter(f.key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#6B91C9] text-white font-semibold shadow-xs'
                          : 'text-[#475467] hover:text-[#1D2939]'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {byMeError && (
            <div className="m-4 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
              {byMeError}
            </div>
          )}

          {loadingByMe ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-11 rounded-lg bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : sharedByMe.length === 0 ? (
            <div className="p-12 text-center">
              <Share2 className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">
                {sharedByMeSearch.trim()
                  ? 'No matching shared documents found'
                  : sharedByMeFilter === 'ALL'
                    ? 'No shared documents yet'
                    : `No shared documents with ${permissionText(sharedByMeFilter)} permission`}
              </p>
              <p className="mt-1 text-xs text-[#667085]">
                {sharedByMeSearch.trim()
                  ? 'Clear the search input or adjust your permission filter.'
                  : 'Use Share on My Uploaded Documents to share files with registered users.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                    <th className="py-3 px-6">Document Name</th>
                    <th className="py-3 px-4">Recipient Username</th>
                    <th className="py-3 px-4">Date Shared</th>
                    <th className="py-3 px-4">Permission</th>
                    <th className="py-3 px-6 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC] text-sm">
                  {sharedByMe.map((share) => (
                    <tr key={share.permissionId} className="hover:bg-[#F7F9FC]/70 transition-colors">
                      <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                        <button
                          type="button"
                          onClick={() => onView(share.documentId)}
                          className="text-left hover:text-[#537AB5] hover:underline cursor-pointer"
                        >
                          {share.documentName}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#344054]">
                        {share.recipientUsername}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-xs text-[#667085] whitespace-nowrap">
                        {formatLocalDate(share.sharedDate)}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            share.permissionType === 'VIEW'
                              ? 'text-[#16A34A]'
                              : share.permissionType === 'DOWNLOAD'
                                ? 'text-[#537AB5]'
                                : 'text-[#D92D20]'
                          }
                        >
                          {permissionText(share.permissionType)}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onView(share.documentId)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            disabled={deleting || Boolean(confirmDeleteTarget)}
                            onClick={() =>
                              setConfirmDeleteTarget({
                                mode: 'SHARED_BY_ME',
                                documentId: share.documentId,
                                documentName: share.documentName,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FEE4E2] disabled:opacity-50 text-[#B42318] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Single Confirmation Popup for Shared by Me & Shared with Me Delete */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D2939]/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shared-doc-delete-confirm-title"
        >
          <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FEF3F2] text-[#D92D20] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h3
                  id="shared-doc-delete-confirm-title"
                  className="font-display text-base font-semibold text-[#1D2939]"
                >
                  Delete Document
                </h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteTarget(null)}
                className="p-1 text-[#667085] hover:text-[#1D2939] rounded-lg hover:bg-[#F7F9FC] cursor-pointer"
                aria-label="Close delete confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-2">
              <p className="text-sm font-medium text-[#1D2939]">
                Are you sure you want to delete this document?
              </p>
              <p className="text-xs text-[#667085]">
                {confirmDeleteTarget.mode === 'SHARED_BY_ME' ? (
                  <>
                    Deleting{' '}
                    <span className="font-semibold text-[#344054]">
                      "{confirmDeleteTarget.documentName}"
                    </span>{' '}
                    will permanently remove it across TrustVault and revoke access for all users.
                  </>
                ) : (
                  <>
                    Removing{' '}
                    <span className="font-semibold text-[#344054]">
                      "{confirmDeleteTarget.documentName}"
                    </span>{' '}
                    will remove it only from your Shared Documents view. The owner's original document and other users' access will remain unchanged.
                  </>
                )}
              </p>
            </div>

            <div className="px-6 py-3.5 border-t border-[#E4E7EC] bg-[#F7F9FC] flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteTarget(null)}
                className="rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] text-xs font-semibold px-3.5 py-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-[#D92D20] hover:bg-[#B42318] disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SharedFilesPage(props: Omit<SharedDocumentsViewProps, 'hideTabSwitcher'>) {
  return <SharedDocumentsView {...props} />;
}
