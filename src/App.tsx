import { useCallback, useEffect, useState } from 'react';
import { Share2, ShieldCheck, UploadCloud, Users } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { AuditTrailPage } from './components/AuditTrailPage';
import { AuthPages } from './components/AuthPages';
import { DashboardPage } from './components/DashboardPage';
import { DocumentShareModal } from './components/DocumentShareModal';
import { DocumentUploadModal } from './components/DocumentUploadPanel';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { MyDocumentsPage } from './components/MyDocumentsPage';
import { SharedAccessControlPage } from './components/SharedAccessControlPage';
import { SharedFilesPage, type SharedDocumentsTab } from './components/SharedFilesPage';
import { ToastContainer } from './components/ToastContainer';
import { ApiError, apiRequest, downloadAuthorizedFile } from './lib/api';
import type { AuthMode, MyDocument, PageKey, ToastMessage, User } from './types';

const PAGE_PATHS: Record<PageKey, string> = {
  dashboard: '/dashboard',
  'my-documents': '/my-documents',
  'access-control': '/access-control',
  'shared-files': '/shared-documents',
  'audit-trail': '/audit-trail',
};

const AUTH_PATHS: Record<AuthMode, string> = {
  login: '/login',
  register: '/register',
  'change-password': '/change-password',
};

function parsePageFromPath(pathname: string): PageKey | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/shared-by-me' || clean === '/shared-with-me' || clean === '/shared-files') {
    return 'shared-files';
  }
  const entry = (Object.entries(PAGE_PATHS) as Array<[PageKey, string]>).find(
    ([, p]) => p === clean
  );
  return entry ? entry[0] : null;
}

function parseSharedTabFromPath(pathname: string): SharedDocumentsTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/shared-with-me' ? 'shared-with-me' : 'shared-by-me';
}

function parseAuthFromPath(pathname: string): AuthMode | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const entry = (Object.entries(AUTH_PATHS) as Array<[AuthMode, string]>).find(
    ([, p]) => p === clean
  );
  return entry ? entry[0] : null;
}

interface HistoryEntry {
  page: PageKey;
  sharedTab?: SharedDocumentsTab;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const [authMode, setAuthMode] = useState<AuthMode>(() => {
    return parseAuthFromPath(window.location.pathname) || 'login';
  });
  const [activePage, setActivePage] = useState<PageKey>(() => {
    return parsePageFromPath(window.location.pathname) || 'dashboard';
  });
  const [sharedFilesTab, setSharedFilesTab] = useState<SharedDocumentsTab>(() => {
    return parseSharedTabFromPath(window.location.pathname);
  });
  const [pageHistory, setPageHistory] = useState<HistoryEntry[]>([]);

  const [loggingOut, setLoggingOut] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [viewingDocumentId, setViewingDocumentId] = useState<string | null>(null);
  const [sharingDocument, setSharingDocument] = useState<MyDocument | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Verify persistent session cookie on load
  useEffect(() => {
    let active = true;
    apiRequest<{ user: User }>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        const currentPage = parsePageFromPath(window.location.pathname) || 'dashboard';
        setActivePage(currentPage);
        if (currentPage === 'shared-files') {
          const tab = parseSharedTabFromPath(window.location.pathname);
          setSharedFilesTab(tab);
          const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
          if (cleanPath !== '/shared-by-me' && cleanPath !== '/shared-with-me' && cleanPath !== PAGE_PATHS['shared-files']) {
            window.history.replaceState({ page: currentPage, sharedTab: tab }, '', PAGE_PATHS[currentPage]);
          }
        } else if (window.location.pathname !== PAGE_PATHS[currentPage]) {
          window.history.replaceState({ page: currentPage }, '', PAGE_PATHS[currentPage]);
        }
      })
      .catch((err) => {
        if (!active) return;
        setUser(null);
        if (err instanceof ApiError && err.status >= 500) {
          notify('error', 'Database connection error', err.message);
        }
        const currentAuth = parseAuthFromPath(window.location.pathname) || 'login';
        setAuthMode(currentAuth);
        if (window.location.pathname !== AUTH_PATHS[currentAuth]) {
          window.history.replaceState({ authMode: currentAuth }, '', AUTH_PATHS[currentAuth]);
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, [notify]);

  // Support browser Back / Forward buttons cleanly
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      if (user) {
        const nextPage = parsePageFromPath(path) || 'dashboard';
        setActivePage(nextPage);
        if (nextPage === 'shared-files') {
          setSharedFilesTab(parseSharedTabFromPath(path));
        } else if (path !== PAGE_PATHS[nextPage]) {
          window.history.replaceState({ page: nextPage }, '', PAGE_PATHS[nextPage]);
        }
      } else {
        const nextAuth = parseAuthFromPath(path) || 'login';
        setAuthMode(nextAuth);
        if (path !== AUTH_PATHS[nextAuth]) {
          window.history.replaceState({ authMode: nextAuth }, '', AUTH_PATHS[nextAuth]);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  const navigateToPage = useCallback(
    (page: PageKey) => {
      if (page === 'shared-files') {
        setSharedFilesTab('shared-by-me');
        if (activePage === 'shared-files') {
          window.history.replaceState(
            { page: 'shared-files', sharedTab: 'shared-by-me' },
            '',
            PAGE_PATHS['shared-files']
          );
          return;
        }
        setPageHistory((prev) => [...prev, { page: activePage, sharedTab: sharedFilesTab }]);
        setActivePage('shared-files');
        window.history.pushState(
          { page: 'shared-files', sharedTab: 'shared-by-me' },
          '',
          PAGE_PATHS['shared-files']
        );
        return;
      }
      if (page === activePage) return;
      setPageHistory((prev) => [...prev, { page: activePage, sharedTab: sharedFilesTab }]);
      setActivePage(page);
      window.history.pushState({ page }, '', PAGE_PATHS[page]);
    },
    [activePage, sharedFilesTab]
  );

  const navigateToSharedTab = useCallback(
    (tab: SharedDocumentsTab) => {
      setSharedFilesTab(tab);
      const targetPath = tab === 'shared-by-me' ? '/shared-by-me' : '/shared-with-me';
      if (activePage !== 'shared-files') {
        setPageHistory((prev) => [...prev, { page: activePage, sharedTab: sharedFilesTab }]);
        setActivePage('shared-files');
      }
      window.history.pushState({ page: 'shared-files', sharedTab: tab }, '', targetPath);
    },
    [activePage, sharedFilesTab]
  );

  const handleBack = useCallback(() => {
    if (pageHistory.length > 0) {
      const prevEntry = pageHistory[pageHistory.length - 1];
      setPageHistory((prev) => prev.slice(0, -1));
      setActivePage(prevEntry.page);
      if (prevEntry.page === 'shared-files') {
        const prevTab = prevEntry.sharedTab || 'shared-by-me';
        setSharedFilesTab(prevTab);
        window.history.pushState(
          { page: 'shared-files', sharedTab: prevTab },
          '',
          prevTab === 'shared-with-me' ? '/shared-with-me' : '/shared-by-me'
        );
      } else {
        window.history.pushState({ page: prevEntry.page }, '', PAGE_PATHS[prevEntry.page]);
      }
    } else if (activePage !== 'dashboard') {
      setActivePage('dashboard');
      window.history.pushState({ page: 'dashboard' }, '', PAGE_PATHS.dashboard);
    }
  }, [pageHistory, activePage]);

  const handleSwitchAuthMode = useCallback((nextMode: AuthMode) => {
    setAuthMode(nextMode);
    window.history.pushState({ authMode: nextMode }, '', AUTH_PATHS[nextMode]);
  }, []);

  const handleAuthSuccess = (authenticatedUser: User) => {
    setUser(authenticatedUser);
    setPageHistory([]);
    setSharedFilesTab('shared-by-me');
    setActivePage('dashboard');
    window.history.pushState({ page: 'dashboard' }, '', PAGE_PATHS.dashboard);
    setRefreshTrigger((n) => n + 1);
    notify('success', `Signed in as ${authenticatedUser.username}`);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear client state even if session already expired
    } finally {
      setLoggingOut(false);
      setUser(null);
      setPageHistory([]);
      setSharedFilesTab('shared-by-me');
      setViewingDocumentId(null);
      setSharingDocument(null);
      setUploadModalOpen(false);
      setAuthMode('login');
      window.history.pushState({ authMode: 'login' }, '', AUTH_PATHS.login);
      notify('info', 'Signed out', 'Your session has been closed.');
    }
  };

  const handleDownload = async (documentId: string, fileName: string) => {
    try {
      await downloadAuthorizedFile(documentId, fileName);
      setRefreshTrigger((n) => n + 1);
      notify('success', 'Download started', `${fileName} retrieved securely.`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Download failed.';
      notify('error', 'Download blocked', msg);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-[#667085]">
          <div className="w-8 h-8 rounded-lg bg-[#6B91C9] flex items-center justify-center text-white">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span>Loading TrustVault...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthPages
          mode={authMode}
          onSwitchMode={handleSwitchAuthMode}
          onAuthSuccess={handleAuthSuccess}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <AppShell
        user={user}
        activePage={activePage}
        canGoBack={pageHistory.length > 0}
        onBack={handleBack}
        onNavigate={navigateToPage}
        onLogout={handleLogout}
        loggingOut={loggingOut}
        headerAction={
          activePage === 'my-documents' ? (
            <div className="flex flex-col items-start sm:items-end gap-3.5">
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                title="Upload File"
                aria-label="Upload File"
                className="inline-flex items-center gap-2 rounded-lg border border-[#D1E0F6] bg-[#EEF3FB] hover:bg-[#537AB5] hover:border-[#537AB5] text-[#355A91] hover:text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UploadCloud className="w-4 h-4 shrink-0" />
                <span>Upload File</span>
              </button>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigateToSharedTab('shared-by-me')}
                  title="Shared By Me"
                  aria-label="Shared By Me"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#EEF3FB] hover:border-[#6B91C9]/60 px-3 py-2 text-xs font-semibold text-[#344054] hover:text-[#355A91] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-[18px] h-[18px] text-[#537AB5] shrink-0" />
                  <span>Shared By Me</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateToSharedTab('shared-with-me')}
                  title="Shared With Me"
                  aria-label="Shared With Me"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#EDF7F5] hover:border-[#539188]/60 px-3 py-2 text-xs font-semibold text-[#344054] hover:text-[#2B5F58] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-[18px] h-[18px] text-[#3F7A72] shrink-0" />
                  <span>Shared With Me</span>
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            user={user}
            refreshTrigger={refreshTrigger}
            onNavigate={navigateToPage}
            onNavigateSharedTab={navigateToSharedTab}
            onUploadComplete={() => setRefreshTrigger((n) => n + 1)}
            onNotify={notify}
          />
        )}
        {activePage === 'my-documents' && (
          <MyDocumentsPage
            refreshTrigger={refreshTrigger}
            onView={setViewingDocumentId}
            onShare={setSharingDocument}
            onDeleted={() => setRefreshTrigger((n) => n + 1)}
            onNotify={notify}
          />
        )}
        {activePage === 'access-control' && (
          <SharedAccessControlPage
            refreshTrigger={refreshTrigger}
            onUpdated={() => setRefreshTrigger((n) => n + 1)}
            onNotify={notify}
          />
        )}
        {activePage === 'shared-files' && (
          <SharedFilesPage
            refreshTrigger={refreshTrigger}
            controlledTab={sharedFilesTab}
            onTabChange={(tab) => {
              setSharedFilesTab(tab);
              window.history.replaceState(
                { page: 'shared-files', sharedTab: tab },
                '',
                tab === 'shared-by-me' ? '/shared-by-me' : '/shared-with-me'
              );
            }}
            onView={setViewingDocumentId}
            onDownload={handleDownload}
            onDeleted={() => setRefreshTrigger((n) => n + 1)}
            onNotify={notify}
          />
        )}
        {activePage === 'audit-trail' && (
          <AuditTrailPage refreshTrigger={refreshTrigger} />
        )}
      </AppShell>

      {viewingDocumentId && (
        <DocumentViewerModal
          documentId={viewingDocumentId}
          onClose={() => {
            setViewingDocumentId(null);
            setRefreshTrigger((n) => n + 1);
          }}
        />
      )}

      {sharingDocument && (
        <DocumentShareModal
          document={sharingDocument}
          onClose={() => setSharingDocument(null)}
          onSaved={() => setRefreshTrigger((n) => n + 1)}
          onNotify={notify}
        />
      )}

      {uploadModalOpen && (
        <DocumentUploadModal
          onClose={() => setUploadModalOpen(false)}
          onUploadComplete={() => setRefreshTrigger((n) => n + 1)}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
