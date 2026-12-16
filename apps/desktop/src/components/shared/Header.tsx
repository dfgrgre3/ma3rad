import React, { memo, useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, HelpCircle, Menu, Search } from 'lucide-react';
import type { User } from '../../types';
import { BranchAccessService } from '../../services/domains/auth/BranchAccessService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { useTheme } from '../../contexts/useTheme';
import { resolvePageTitle } from '../../utils/navigation/resolvePageTitle';
import { useSharedNavigationGroups } from '../../hooks/domains/config/useNavigationGroups';
import { ProfileMenu } from '../ui/ProfileMenu';
import { GlobalSearch } from './GlobalSearch';
import { HeaderNav } from './HeaderNav';
import { useToast } from '../ui/Toast';
import { getActivityHomePath } from '../../config/activityPageVisibility';

interface HeaderProps {
  currentUser: User | null;
  unreadNotifications?: number;
  onLogout?: () => void;
  onSwitchUser?: (userId: string) => void;
  onOpenSidebar?: () => void;
  /** Opens the global keyboard shortcuts help (also available with F1). */
  onOpenShortcuts?: () => void;
  /** `header` moves the main navigation into the top bar on large screens. */
  navigationLayout?: 'sidebar' | 'header';
}

export const Header: React.FC<HeaderProps> = memo(({
  currentUser,
  unreadNotifications = 0,
  onLogout,
  onSwitchUser,
  onOpenSidebar,
  onOpenShortcuts,
  navigationLayout = 'sidebar',
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const { settings } = useTheme();
  const toast = useToast();
  const branchAccess = useMemo(() => new BranchAccessService(), []);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [activeBranchId, setActiveBranchId] = useState('');
  const isTopNav = navigationLayout === 'header';
  const navigationGroups = useSharedNavigationGroups();

  const page = useMemo(
    () => resolvePageTitle(location.pathname, currentUser, navigationGroups),
    [currentUser, location.pathname, navigationGroups]
  );

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleSearchShortcut);
    return () => window.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  useEffect(() => {
    if (!currentUser || !PermissionService.can(currentUser, 'ui.branches.branches.view')) {
      setBranches([]);
      setActiveBranchId('');
      return;
    }
    try {
      const available = branchAccess.getSelectableBranches(currentUser);
      setBranches(available);
      setActiveBranchId(branchAccess.getCurrentBranchId(currentUser));
    } catch (error) {
      toast.error('تعذر تحديد الفرع النشط', error instanceof Error ? error.message : String(error));
    }
  }, [branchAccess, currentUser, toast]);

  const switchBranch = (branchId: string) => {
    if (!branchId || branchId === activeBranchId) return;
    try {
      branchAccess.setCurrentBranchId(branchId, currentUser || undefined);
      window.location.reload();
    } catch (error) {
      toast.error('تعذر التبديل بين الفروع', error instanceof Error ? error.message : String(error));
    }
  };

  const closeSearch = () => {
    setSearchOpen(false);
  };

  const brandName = settings.brandName || 'سيراميسيس';
  const shortName = settings.brandShortName === 'C' ? 'س' : settings.brandShortName || 'س';

  return (
    <header className="app-header win-header flex h-12 shrink-0 select-none items-center gap-2 px-2 sm:px-3">
      {/* Sidebar toggle (compact screens) */}
      <button
        type="button"
        onClick={onOpenSidebar}
        className="win-btn win-btn--ghost lg:hidden !min-h-8 !min-w-8 !px-2"
        aria-label="فتح القائمة الجانبية"
        aria-haspopup="dialog"
      >
        <Menu className="h-4 w-4" />
      </button>

      {/* Brand identity and header navigation */}
      <NavLink to={getActivityHomePath()} className="flex min-w-0 shrink-0 items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[var(--win-radius)] bg-[var(--win-accent)] text-xs font-bold text-[var(--win-accent-text)]">
          {settings.brandLogoDataUrl ? (
            <img src={settings.brandLogoDataUrl} alt="الشعار" className="h-full w-full object-cover" />
          ) : (
            shortName.slice(0, 2)
          )}
        </span>
        <span
          className={`truncate text-[13px] font-semibold text-[var(--win-text)] ${
            isTopNav ? 'hidden xl:block' : 'hidden sm:block'
          }`}
        >
          {brandName}
        </span>
      </NavLink>

      {isTopNav ? (
        /* Main navigation moved into the header (large screens only). */
        <>
          <HeaderNav onOpenQuickCommand={() => setSearchOpen(true)} />
        </>
      ) : (
        /* Current page — hidden on narrow screens to keep the top bar uncluttered; the page itself renders its own heading. */
        <div className="hidden min-w-0 flex-col justify-center leading-tight min-[420px]:flex">
          <h1 className="truncate text-[13px] font-semibold text-[var(--win-text)]">{page.title}</h1>
        </div>
      )}

      {/* Actions */}
      <div className="ms-auto flex shrink-0 flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className={`flex min-h-8 items-center gap-2 rounded-[var(--win-radius)] border border-[var(--win-border-strong)] bg-[var(--win-surface)] px-2.5 text-[12px] text-[var(--win-text-secondary)] transition-colors hover:border-[var(--win-accent)] hover:bg-[var(--win-accent-soft)] ${
            isTopNav ? 'lg:hidden' : ''
          }`}
          title="بحث شامل (Ctrl+K)"
          aria-label="بحث شامل"
          aria-haspopup="dialog"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">بحث</span>
          <kbd className="hidden rounded-[var(--ui-radius-sm)] border border-[var(--win-border)] px-1 text-[10px] text-[var(--win-text-muted)] xl:inline">
            Ctrl K
          </kbd>
        </button>

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="win-btn win-btn--ghost hidden !min-h-8 !px-2 sm:flex"
            title="اختصارات لوحة المفاتيح (F1)"
            aria-label="اختصارات لوحة المفاتيح (F1)"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/notifications')}
          className="win-btn win-btn--ghost relative hidden !min-h-8 !px-2 sm:flex"
          title={unreadNotifications ? `لديك ${unreadNotifications} إشعار غير مقروء` : 'الإشعارات'}
          aria-label="الإشعارات"
        >
          <Bell className="h-4 w-4" />
          {unreadNotifications > 0 && (
            <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-[#c42b1c] px-1 text-center text-[9px] font-bold leading-[16px] text-white">
              {unreadNotifications > 99 ? '99+' : unreadNotifications}
            </span>
          )}
        </button>

        {currentUser && (
          <ProfileMenu
            currentUser={currentUser}
            unreadNotifications={unreadNotifications}
            onLogout={onLogout}
            onSwitchUser={onSwitchUser}
            branches={branches}
            activeBranchId={activeBranchId}
            onBranchChange={switchBranch}
          />
        )}
      </div>

      <GlobalSearch
        open={searchOpen}
        onClose={closeSearch}
        currentUser={currentUser}
      />
    </header>
  );
});

Header.displayName = 'Header';
