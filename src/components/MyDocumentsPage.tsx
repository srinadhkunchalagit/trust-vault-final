import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  FileText,
  FolderLock,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, formatLocalDate } from '../lib/api';
import type { MyDocument } from '../types';

interface MyDocumentsPageProps {
  refreshTrigger: number;
  onView: (documentId: string) => void;
  onShare: (document: MyDocument) => void;
  onDeleted: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

export function MyDocumentsPage({
  refreshTrigger,
  onView,
  onShare,
  onDeleted,
  onNotify,
}: MyDocumentsPageProps) {
  // My Uploaded Documents (unshared only) + Search
  const [uploadedDocs, setUploadedDocs] = useState<MyDocument[]>([]);
  const [myUploadedCount, setMyUploadedCount] = useState<number>(0);
  const [sharedDocumentsCount, setSharedDocumentsCount] = useState<number>(0);
  const [uploadedSearch, setUploadedSearch] = useState('');
  const [uploadedSuggestionsOpen, setUploadedSuggestionsOpen] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);

  // Single Delete Confirmation Dialog for My Uploaded Documents
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<MyDocument | null>(null);
  const [deletingOwnedId, setDeletingOwnedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoadingDocs(true);
      setDocsError(null);
      const params = new URLSearchParams();
      if (uploadedSearch.trim()) params.set('search', uploadedSearch.trim());
      const qs = params.toString();

      apiRequest<{
        documents: MyDocument[];
        counts?: { myUploadedCount: number; sharedDocumentsCount: number };
      }>(`/api/documents/my${qs ? `?${qs}` : ''}`)
        .then((res) => {
          if (active) {
            setUploadedDocs(res.documents);
            setMyUploadedCount(res.counts?.myUploadedCount ?? res.documents.length);
            setSharedDocumentsCount(res.counts?.sharedDocumentsCount ?? 0);
          }
        })
        .catch((err) => {
          if (active) {
            setDocsError(err instanceof ApiError ? err.message : 'Unable to load your documents.');
          }
        })
        .finally(() => {
          if (active) setLoadingDocs(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [uploadedSearch, refreshTrigger]);

  const uploadedSuggestions = useMemo(() => {
    if (!uploadedSearch.trim()) return [];
    const seen = new Set<string>();
    const list: MyDocument[] = [];
    for (const doc of uploadedDocs) {
      const key = doc.documentName.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(doc);
      }
    }
    return list;
  }, [uploadedDocs, uploadedSearch]);

  const handleConfirmOwnerDelete = async () => {
    if (!confirmDeleteDoc || deletingOwnedId) return;
    const target = confirmDeleteDoc;
    setDeletingOwnedId(target.documentId);

    try {
      await apiRequest(`/api/documents/${encodeURIComponent(target.documentId)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteDoc(null);
      setUploadedDocs((prev) => prev.filter((d) => d.documentId !== target.documentId));
      onNotify(
        'success',
        'Document deleted',
        `"${target.documentName}" has been permanently deleted across TrustVault.`
      );
      onDeleted();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to delete document.';
      onNotify('error', 'Delete failed', msg);
    } finally {
      setDeletingOwnedId(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="w-full bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-visible">
        <div className="px-6 py-4 border-b border-[#E4E7EC] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <FolderLock className="w-4 h-4 text-[#6B91C9]" />
            <h2 className="font-display text-base font-semibold text-[#1D2939]">
              My Uploaded Documents
            </h2>
            <span className="text-xs text-[#667085] ml-0.5">({myUploadedCount})</span>
            <span className="text-xs text-[#D0D5DD]" aria-hidden="true">·</span>
            <span className="text-xs text-[#667085]">
              Shared Documents:{' '}
              <span className="font-semibold text-[#344054] tabular-nums">
                {sharedDocumentsCount}
              </span>
            </span>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search uploaded documents by name"
              value={uploadedSearch}
              onFocus={() => {
                if (uploadedSearch.trim()) setUploadedSuggestionsOpen(true);
              }}
              onBlur={() => {
                setTimeout(() => setUploadedSuggestionsOpen(false), 120);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setUploadedSuggestionsOpen(false);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setUploadedSearch(val);
                setUploadedSuggestionsOpen(val.trim().length > 0);
              }}
              placeholder="Search by document name..."
              className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-8 py-2 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
            {uploadedSearch && (
              <button
                type="button"
                aria-label="Clear uploaded document search"
                onClick={() => {
                  setUploadedSearch('');
                  setUploadedSuggestionsOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#667085] hover:text-[#1D2939] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {uploadedSuggestionsOpen && uploadedSearch.trim().length >= 1 && (
              <div
                role="listbox"
                aria-label="Uploaded document suggestions"
                className="absolute z-30 left-0 right-0 mt-1 bg-[#FFFFFF] border border-[#E4E7EC] rounded-lg shadow-lg max-h-56 overflow-y-auto"
              >
                {loadingDocs ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">Searching...</div>
                ) : uploadedSuggestions.length === 0 ? (
                  <div className="px-3.5 py-2.5 text-xs text-[#667085]">
                    No matching uploaded documents
                  </div>
                ) : (
                  uploadedSuggestions.map((doc) => (
                    <button
                      key={doc.documentId}
                      type="button"
                      role="option"
                      aria-selected={
                        uploadedSearch.toLowerCase() === doc.documentName.toLowerCase()
                      }
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setUploadedSearch(doc.documentName);
                        setUploadedSuggestionsOpen(false);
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
        </div>

        {docsError && (
          <div className="m-4 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
            {docsError}
          </div>
        )}

        {loadingDocs ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-11 rounded-lg bg-[#F7F9FC] animate-pulse" />
            ))}
          </div>
        ) : uploadedDocs.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="w-9 h-9 text-[#98A2B3] mx-auto" />
            <p className="mt-3 text-sm font-semibold text-[#1D2939]">
              {uploadedSearch.trim()
                ? 'No matching uploaded documents found'
                : sharedDocumentsCount > 0
                  ? 'No unshared uploaded documents'
                  : 'No documents uploaded yet.'}
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              {uploadedSearch.trim()
                ? 'Clear the search field to restore all unshared uploaded documents.'
                : sharedDocumentsCount > 0
                  ? 'All of your uploaded documents are currently shared.'
                  : 'Upload a document using the Upload File button above or from the Dashboard.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                  <th className="py-3 px-6">Document Name</th>
                  <th className="py-3 px-4">Uploaded Date</th>
                  <th className="py-3 px-4">File Type</th>
                  <th className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] text-sm">
                {uploadedDocs.map((doc) => (
                  <tr key={doc.documentId} className="hover:bg-[#F7F9FC]/70 transition-colors">
                    <td className="py-3.5 px-6 font-semibold text-[#1D2939]">
                      <button
                        type="button"
                        onClick={() => onView(doc.documentId)}
                        className="text-left hover:text-[#537AB5] hover:underline cursor-pointer"
                      >
                        {doc.documentName}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-xs text-[#667085] whitespace-nowrap">
                      {formatLocalDate(doc.uploadedAt)}
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-xs text-[#344054] whitespace-nowrap">
                      {doc.fileType}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onView(doc.documentId)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View File</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onShare(doc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#EEF3FB] hover:border-[#6B91C9]/50 text-[#344054] hover:text-[#355A91] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDoc(doc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FEE4E2] text-[#B42318] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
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

      {/* Single Confirmation Popup for My Uploaded Documents Delete */}
      {confirmDeleteDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D2939]/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FEF3F2] text-[#D92D20] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h3
                  id="delete-confirm-title"
                  className="font-display text-base font-semibold text-[#1D2939]"
                >
                  Delete Document
                </h3>
              </div>
              <button
                type="button"
                disabled={Boolean(deletingOwnedId)}
                onClick={() => setConfirmDeleteDoc(null)}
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
                Deleting{' '}
                <span className="font-semibold text-[#344054]">
                  "{confirmDeleteDoc.documentName}"
                </span>{' '}
                will permanently remove it and revoke access for all users.
              </p>
            </div>

            <div className="px-6 py-3.5 border-t border-[#E4E7EC] bg-[#F7F9FC] flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(deletingOwnedId)}
                onClick={() => setConfirmDeleteDoc(null)}
                className="rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] text-xs font-semibold px-3.5 py-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingOwnedId)}
                onClick={handleConfirmOwnerDelete}
                className="rounded-lg bg-[#D92D20] hover:bg-[#B42318] disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 cursor-pointer"
              >
                {deletingOwnedId ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
