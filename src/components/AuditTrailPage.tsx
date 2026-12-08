import { useEffect, useState } from 'react';
import { Calendar, ClipboardList, RefreshCw, Search, Shield } from 'lucide-react';
import { ApiError, apiRequest, formatLocalDateTime } from '../lib/api';
import type { AuditLogEntry } from '../types';

const ACTION_OPTIONS = [
  'ALL',
  'Registered In',
  'Logged In',
  'Logged Out',
  'Document uploaded',
  'Document viewed',
  'Document downloaded',
  'Document Shared',
  'Access granted (View Only)',
  'Access granted (Download)',
  'Access Revoked (View Only)',
  'Access Revoked (Download)',
  'Document deleted',
] as const;

export function AuditTrailPage({ refreshTrigger }: { refreshTrigger: number }) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [manualReload, setManualReload] = useState(0);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      if (selectedDate) {
        const startLocal = new Date(`${selectedDate}T00:00:00`);
        const endLocal = new Date(`${selectedDate}T23:59:59.999`);
        if (!Number.isNaN(startLocal.getTime()) && !Number.isNaN(endLocal.getTime())) {
          params.set('dateFrom', startLocal.toISOString());
          params.set('dateTo', endLocal.toISOString());
        }
      }

      apiRequest<{ logs: AuditLogEntry[] }>(`/api/audit-logs?${params.toString()}`)
        .then((res) => {
          if (active) setLogs(res.logs);
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiError ? err.message : 'Unable to load audit trail.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, actionFilter, selectedDate, refreshTrigger, manualReload]);

  const hasFilters = Boolean(search.trim() || actionFilter !== 'ALL' || selectedDate);

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E4E7EC]">
          <div className="flex items-center gap-2 text-xs text-[#667085]">
            <Shield className="w-4 h-4 text-[#6B91C9] shrink-0" />
            <span>
              Audit trail displaying your activity and recipient actions on documents you own.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setManualReload((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] px-3 py-1.5 text-xs font-semibold text-[#344054] self-start sm:self-auto cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by document name or username..."
              className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-3.5 py-2 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            />
          </div>

          <div>
            <select
              aria-label="Filter by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-2 text-sm text-[#1D2939] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
            >
              {ACTION_OPTIONS.map((act) => (
                <option key={act} value={act}>
                  {act === 'ALL' ? 'All Actions' : act}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Calendar className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="Filter by date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-3 py-2 text-sm text-[#1D2939] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActionFilter('ALL');
                  setSelectedDate('');
                }}
                className="rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] px-3 py-2 text-xs font-semibold text-[#475467] cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
          {error}
        </div>
      )}

      <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 rounded-lg bg-[#F7F9FC] animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardList className="w-9 h-9 text-[#98A2B3] mx-auto" />
            <p className="mt-3 text-sm font-semibold text-[#1D2939]">No audit records found</p>
            <p className="mt-1 text-xs text-[#667085]">
              {hasFilters
                ? 'Try clearing or adjusting your search, action, or date filter.'
                : 'User and document activity will appear here as actions occur.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F7F9FC] text-xs font-semibold text-[#667085]">
                  <th className="py-3 px-6">Username</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Document Name</th>
                  <th className="py-3 px-6 text-right">Date & Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] text-sm">
                {logs.map((entry) => (
                  <tr key={entry.auditId} className="hover:bg-[#F7F9FC]/70 transition-colors">
                    <td className="py-3 px-6 text-[#344054] font-medium whitespace-nowrap">
                      {entry.username}
                    </td>
                    <td className="py-3 px-4 text-[#344054] whitespace-nowrap">{entry.action}</td>
                    <td className="py-3 px-4 font-medium text-[#1D2939] whitespace-nowrap">
                      {entry.documentName || 'Account Security'}
                    </td>
                    <td className="py-3 px-6 text-right font-mono-tabular text-xs text-[#667085] whitespace-nowrap">
                      {formatLocalDateTime(entry.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
