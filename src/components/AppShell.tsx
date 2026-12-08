import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ClipboardList,
  FolderLock,
  LayoutDashboard,
  LogOut,
  Menu,
  Share2,
  Shield,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { PageKey, User } from '../types';

interface AppShellProps {
  user: User;
  activePage: PageKey;
  canGoBack: boolean;
  onBack: () => void;
  onNavigate: (page: PageKey) => void;
  onLogout: () => void;
  loggingOut: boolean;
  headerAction?: ReactNode;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'my-documents', label: 'My Documents', icon: FolderLock },
  { key: 'shared-files', label: 'Shared Documents', icon: Share2 },
  { key: 'access-control', label: 'Shared Access Control', icon: Shield },
  { key: 'audit-trail', label: 'Audit Trail', icon: ClipboardList },
];

const PAGE_TITLES: Record<PageKey, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Upload documents privately and monitor your workspace summary.',
  },
  'my-documents': {
    title: 'My Documents',
    subtitle: 'View your uploaded documents and share them with registered users.',
  },
  'access-control': {
    title: 'Shared Access Control',
    subtitle: 'Manage Access with View Only, Download, Grant, and Revoke controls.',
  },
  'shared-files': {
    title: 'Shared Documents',
    subtitle: 'View documents shared with you and review documents you have shared.',
  },
  'audit-trail': {
    title: 'Audit Trail',
    subtitle: 'Activity log for your account and documents you own.',
  },
};

export function AppShell({
  user,
  activePage,
  canGoBack,
  onBack,
  onNavigate,
  onLogout,
  loggingOut,
  headerAction,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (page: PageKey) => {
    setMobileMenuOpen(false);
    onNavigate(page);
  };

  const pageMeta = PAGE_TITLES[activePage];

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#344054] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#FFFFFF] border-r border-[#E4E7EC]">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-[#E4E7EC]">
          <div className="w-8 h-8 rounded-lg bg-[#6B91C9] flex items-center justify-center text-white shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-[#1D2939] whitespace-nowrap">
            TrustVault
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#EEF3FB] text-[#355A91] font-semibold'
                    : 'text-[#475467] hover:bg-[#F7F9FC] hover:text-[#1D2939]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#537AB5]' : 'text-[#667085]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E4E7EC]">
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#475467] hover:bg-[#FEF3F2] hover:text-[#B42318] transition-colors cursor-pointer disabled:opacity-60"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{loggingOut ? 'Logging out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1D2939]/30 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[80vw] bg-[#FFFFFF] border-r border-[#E4E7EC] flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#E4E7EC]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#6B91C9] flex items-center justify-center text-white">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <span className="font-display text-lg font-bold text-[#1D2939]">TrustVault</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#667085] hover:text-[#1D2939] rounded-md"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item.key)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#EEF3FB] text-[#355A91] font-semibold'
                        : 'text-[#475467] hover:bg-[#F7F9FC] hover:text-[#1D2939]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#537AB5]' : 'text-[#667085]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-[#E4E7EC]">
              <button
                type="button"
                onClick={onLogout}
                disabled={loggingOut}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#475467] hover:bg-[#FEF3F2] hover:text-[#B42318] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{loggingOut ? 'Logging out...' : 'Logout'}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-[#FFFFFF] border-b border-[#E4E7EC] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#475467] hover:text-[#1D2939] rounded-lg hover:bg-[#F7F9FC]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2 text-sm text-[#667085]">
              <span className="hidden sm:inline font-medium text-[#667085]">TrustVault</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-[#1D2939] truncate">{pageMeta.title}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 text-sm text-[#344054]">
              <span className="w-8 h-8 rounded-full bg-[#EEF3FB] border border-[#D1E0F6] flex items-center justify-center text-[#537AB5] shrink-0">
                <UserIcon className="w-4 h-4" />
              </span>
              <span className="font-medium text-[#1D2939] max-w-[140px] truncate hidden sm:inline">
                {user.username}
              </span>
            </div>

            <button
              type="button"
              onClick={onLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F7F9FC] text-[#344054] hover:text-[#1D2939] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{loggingOut ? 'Signing out...' : 'Logout'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl w-full mx-auto">
          <div className="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="min-w-0">
              {activePage !== 'dashboard' && (
                <button
                  type="button"
                  onClick={onBack}
                  className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#537AB5] hover:text-[#355A91] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{canGoBack ? 'Back' : 'Back to Dashboard'}</span>
                </button>
              )}
              <h1 className="font-display text-2xl font-semibold text-[#1D2939] tracking-tight">
                {pageMeta.title}
              </h1>
              <p className="mt-1 text-sm text-[#667085]">{pageMeta.subtitle}</p>
            </div>
            {headerAction && <div className="shrink-0 sm:pt-1">{headerAction}</div>}
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}
