import { useEffect, useMemo, useState } from 'react';
import { Check, Search, Share2, Users, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type { AccessControlUser, MyDocument } from '../types';

type SharePermissionOption = 'VIEW' | 'DOWNLOAD';

interface DocumentShareModalProps {
  document: MyDocument;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (type: 'success' | 'error', title: string, message?: string) => void;
}

export function DocumentShareModal({
  document,
  onClose,
  onSaved,
  onNotify,
}: DocumentShareModalProps) {
  const [users, setUsers] = useState<AccessControlUser[]>([]);
  const [selectedPermissions, setSelectedPermissions] = useState<
    Record<string, SharePermissionOption | null>
  >({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    apiRequest<{
      document: { documentId: string; documentName: string; fileType: string };
      users: AccessControlUser[];
    }>(`/api/documents/access-control/${encodeURIComponent(document.documentId)}`)
      .then((res) => {
        if (!active) return;
        setUsers(res.users);
        // Neither View Only nor Download is preselected by default
        const map: Record<string, SharePermissionOption | null> = {};
        for (const u of res.users) {
          map[u.userId] = null;
        }
        setSelectedPermissions(map);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load registered users.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [document.documentId]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.username.toLowerCase().includes(q));
  }, [users, search]);

  const selectedCount = useMemo(() => {
    return users.filter((u) => {
      const sel = selectedPermissions[u.userId];
      return sel === 'VIEW' || sel === 'DOWNLOAD';
    }).length;
  }, [users, selectedPermissions]);

  const handleSelectPermission = (userId: string, permission: SharePermissionOption) => {
    setSelectedPermissions((prev) => ({
      ...prev,
      [userId]: prev[userId] === permission ? null : permission,
    }));
  };

  const handleSave = async () => {
    if (saving || selectedCount === 0) return;
    setSaving(true);
    setError(null);

    try {
      const payload = users
        .map((u) => {
          const perm = selectedPermissions[u.userId];
          if (perm !== 'VIEW' && perm !== 'DOWNLOAD') return null;
          return {
            recipientId: u.userId,
            permissionType: perm,
          };
        })
        .filter((item): item is { recipientId: string; permissionType: SharePermissionOption } =>
          Boolean(item)
        );

      if (payload.length === 0) {
        setSaving(false);
        return;
      }

      const res = await apiRequest<{ success: boolean; changesApplied: number }>(
        `/api/documents/access-control/${encodeURIComponent(document.documentId)}/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ permissions: payload }),
        }
      );

      if (res.changesApplied > 0) {
        onNotify(
          'success',
          'Sharing permissions saved',
          `Shared "${document.documentName}" with ${payload.length} ${payload.length === 1 ? 'recipient' : 'recipients'}.`
        );
      } else {
        onNotify(
          'success',
          'Permissions confirmed',
          `Selected permissions for "${document.documentName}" are saved.`
        );
      }

      onSaved();
      onClose();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to save sharing permissions.';
      setError(msg);
      onNotify('error', 'Share failed', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D2939]/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EEF3FB] text-[#537AB5] flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="share-modal-title" className="font-display text-base font-semibold text-[#1D2939] truncate">
                Share Document · {document.documentName}
              </h2>
              <p className="text-xs text-[#667085]">
                Select View Only or Download for each registered user you want to share with.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#667085] hover:text-[#1D2939] rounded-lg hover:bg-[#F7F9FC] shrink-0 cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-3.5 border-b border-[#E4E7EC] bg-[#F7F9FC]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registered users by username..."
              className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-3.5 py-2 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E4E7EC]">
          {error && (
            <div className="m-4 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-xl bg-[#F7F9FC] animate-pulse" />
              ))}
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-10 text-center">
              <Users className="w-8 h-8 text-[#98A2B3] mx-auto" />
              <p className="mt-3 text-sm font-semibold text-[#1D2939]">
                {search.trim() ? 'No matching registered users' : 'No other registered users yet'}
              </p>
              <p className="mt-1 text-xs text-[#667085]">
                {search.trim()
                  ? 'Try another username search query.'
                  : 'Other users need to register before you can share documents with them.'}
              </p>
            </div>
          ) : (
            filteredUsers.map((u) => {
              const selectedPermission = selectedPermissions[u.userId] ?? null;
              return (
                <div
                  key={u.userId}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#F7F9FC]/60"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1D2939] truncate">{u.username}</p>
                    <p className="text-xs text-[#667085] mt-0.5">
                      {selectedPermission === 'VIEW' ? (
                        <>
                          Selected:{' '}
                          <span className="font-semibold text-[#16A34A]">View Only</span>
                        </>
                      ) : selectedPermission === 'DOWNLOAD' ? (
                        <>
                          Selected:{' '}
                          <span className="font-semibold text-[#537AB5]">Download</span>
                        </>
                      ) : (
                        <span>Not selected</span>
                      )}
                    </p>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label={`Permission for ${u.username}`}
                    className="inline-flex flex-wrap items-center gap-1.5 bg-[#F7F9FC] border border-[#E4E7EC] p-1 rounded-lg self-start sm:self-auto"
                  >
                    {(
                      [
                        {
                          value: 'VIEW',
                          label: 'View Only',
                          activeClass: 'bg-[#16A34A] text-white shadow-xs ring-1 ring-[#15803D]',
                        },
                        {
                          value: 'DOWNLOAD',
                          label: 'Download',
                          activeClass: 'bg-[#6B91C9] text-white shadow-xs ring-1 ring-[#537AB5]',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = selectedPermission === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={saving}
                          onClick={() => handleSelectPermission(u.userId, opt.value)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                            active
                              ? opt.activeClass
                              : 'text-[#475467] hover:text-[#1D2939] hover:bg-white/80'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-[#E4E7EC] bg-[#FFFFFF] flex items-center justify-between gap-3">
          <p className="text-xs text-[#667085]">
            View Only allows reading only. Download allows viewing and downloading.
          </p>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] text-xs font-semibold px-3.5 py-2 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || loading || users.length === 0 || selectedCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold px-4 py-2 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Permissions'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
