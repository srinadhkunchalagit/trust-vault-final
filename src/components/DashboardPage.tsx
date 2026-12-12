import { useEffect, useState } from 'react';
import {
  ArrowRight,
  FileText,
  FolderLock,
  Share2,
  Users,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type { DashboardData, PageKey, User } from '../types';
import { DocumentUploadPanel } from './DocumentUploadPanel';
import type { SharedDocumentsTab } from './SharedFilesPage';

interface DashboardPageProps {
  user: User;
  refreshTrigger: number;
  onNavigate: (page: PageKey) => void;
  onNavigateSharedTab: (tab: SharedDocumentsTab) => void;
  onUploadComplete: () => void;
  onNotify: (type: 'success' | 'error', title: string, message?: string) => void;
}

export function DashboardPage({
  user,
  refreshTrigger,
  onNavigate,
  onNavigateSharedTab,
  onUploadComplete,
  onNotify,
}: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to load dashboard overview.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <section className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-6">
        <h2 className="font-display text-xl font-semibold text-[#1D2939]">
          Welcome back, {user.username}
        </h2>
        <p className="mt-1 text-sm text-[#667085] max-w-2xl">
          Documents uploaded here are private by default and stored permanently. Configure permissions in Shared Access Control whenever you are ready to share.
        </p>
      </section>

      {error && (
        <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-4 py-3 text-sm text-[#B42318]">
          {error}
        </div>
      )}

      {/* Metrics Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#667085]">My Uploaded Documents</span>
            <FolderLock className="w-4 h-4 text-[#6B91C9]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-semibold text-[#1D2939] tabular-nums">
              {loading ? '—' : data?.stats.totalUploaded ?? 0}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('my-documents')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#537AB5] hover:underline cursor-pointer"
            >
              <span>Open My Documents</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#667085]">Shared By Me</span>
            <Share2 className="w-4 h-4 text-[#539188]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-semibold text-[#1D2939] tabular-nums">
              {loading ? '—' : data?.stats.totalSharedByMe ?? 0}
            </span>
            <button
              type="button"
              onClick={() => onNavigateSharedTab('shared-by-me')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#537AB5] hover:underline cursor-pointer"
            >
              <span>Open Shared by Me Documents</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#667085]">Shared With Me</span>
            <Users className="w-4 h-4 text-[#6B91C9]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-display text-3xl font-semibold text-[#1D2939] tabular-nums">
              {loading ? '—' : data?.stats.totalSharedWithMe ?? 0}
            </span>
            <button
              type="button"
              onClick={() => onNavigateSharedTab('shared-with-me')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#537AB5] hover:underline cursor-pointer"
            >
              <span>Open Shared by Me Documents</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {!loading &&
        !error &&
        data &&
        data.stats.totalUploaded === 0 &&
        data.stats.totalSharedByMe === 0 &&
        data.stats.totalSharedWithMe === 0 && (
          <section className="bg-[#FFFFFF] border border-[#E4E7EC] rounded-xl px-6 py-5 flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-lg bg-[#F7F9FC] border border-[#E4E7EC] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#667085]" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#1D2939]">No documents uploaded yet.</p>
              <p className="text-xs text-[#667085] mt-0.5">
                Upload a document below to store it privately in TrustVault.
              </p>
            </div>
          </section>
        )}

      {/* Existing Document Upload Section */}
      <DocumentUploadPanel
        idPrefix="dashboard"
        onUploadComplete={onUploadComplete}
        onNotify={onNotify}
      />
    </div>
  );
}
