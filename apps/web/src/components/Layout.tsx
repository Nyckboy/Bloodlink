import { ReactNode, useEffect, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Role, useAuth } from '../lib/auth';
import { disconnectRealtime } from '../lib/realtime';
import { NotificationBell } from './NotificationBell';
import { cx, Icon } from './ui';

export function Logo({ subtitle }: { subtitle?: string }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-on-primary">
        <Icon name="water_drop" filled className="text-[18px]" />
      </span>
      <span>
        <span className="block font-display text-lg leading-tight font-bold tracking-tight text-on-surface">
          BloodLink
        </span>
        {subtitle && <span className="block text-[11px] font-medium text-outline">{subtitle}</span>}
      </span>
    </Link>
  );
}

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => i18n.changeLanguage(i18n.language === 'ar' ? 'fr' : 'ar')}
      aria-label={t('nav.language')}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
    >
      <Icon name="translate" className="text-[18px]" />
      <span className="hidden sm:inline">{t('nav.language')}</span>
    </button>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: string;
  soon?: boolean;
}

/** Menu of each role. Items marked `soon` open a placeholder until their service exists. */
export function useNavItems(): { title: string; items: NavItem[] }[] {
  const { t } = useTranslation();
  const { user } = useAuth();
  const has = (r: Role) => user?.roles.includes(r);
  const groups: { title: string; items: NavItem[] }[] = [];
  if (has('DONOR'))
    groups.push({
      title: t('roles.DONOR'),
      items: [
        { to: '/donor', label: t('nav.dashboard'), icon: 'dashboard' },
        { to: '/donor/centers', label: t('nav.centersMap'), icon: 'map' },
        { to: '/donor/appointments', label: t('nav.appointments'), icon: 'event', soon: true },
        { to: '/donor/precheck', label: t('nav.precheck'), icon: 'fact_check', soon: true },
        { to: '/donor/impact', label: t('nav.impact'), icon: 'military_tech', soon: true },
        { to: '/donor/profile', label: t('nav.profile'), icon: 'person' }
      ]
    });
  if (has('CENTER_AGENT'))
    groups.push({
      title: t('roles.CENTER_AGENT'),
      items: [
        { to: '/center', label: t('nav.myCenter'), icon: 'local_hospital' },
        { to: '/center/checkin', label: t('nav.checkin'), icon: 'qr_code_scanner', soon: true },
        {
          to: '/center/appointments',
          label: t('nav.centerAppointments'),
          icon: 'event_available',
          soon: true
        }
      ]
    });
  if (has('ADMIN'))
    groups.push({
      title: t('roles.ADMIN'),
      items: [
        { to: '/admin', label: t('admin.title'), icon: 'admin_panel_settings' },
        { to: '/admin/audit', label: t('nav.audit'), icon: 'history', soon: true }
      ]
    });
  if (user)
    groups.push({
      title: t('nav.everyone'),
      items: [{ to: '/community', label: t('nav.community'), icon: 'volunteer_activism' }]
    });
  return groups;
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const groups = useNavItems();
  return (
    <nav className="space-y-5 p-3">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-3 pb-1.5 font-mono text-[10px] font-semibold tracking-wider text-outline uppercase">
            {g.title}
          </p>
          <div className="space-y-0.5">
            {g.items.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end
                onClick={onNavigate}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon name={l.icon} filled={isActive} className="text-[20px]" />
                    <span className="min-w-0 flex-1 truncate">{l.label}</span>
                    {l.soon && (
                      <span className="rounded-full bg-surface-container px-1.5 py-0.5 text-[10px] font-semibold text-outline">
                        {t('soon.short')}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join('') || 'BL'
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const groups = useNavItems();
  const current = groups
    .flatMap((g) => g.items)
    .filter((i) => location.pathname === i.to || location.pathname.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  const role = user?.roles[0];

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const signOut = () => {
    disconnectRealtime();
    logout();
  };

  const userBox = (
    <div className="border-t border-outline-variant p-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-on-secondary">
          {initials(user?.name ?? '')}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-on-surface">{user?.name}</div>
          <div className="truncate text-xs text-outline">{role && t(`roles.${role}`)}</div>
        </div>
      </div>
      <button
        type="button"
        onClick={signOut}
        className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container"
      >
        <Icon name="logout" flip className="text-[16px]" />
        {t('nav.logout')}
      </button>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface-container-low">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between border-e border-outline-variant bg-surface md:flex">
        <div className="min-h-0 overflow-y-auto">
          <div className="flex h-16 items-center border-b border-outline-variant px-5">
            <Logo subtitle={t('nav.portal')} />
          </div>
          <SideNav />
        </div>
        {userBox}
      </aside>

      {/* Drawer (mobile) */}
      {menuOpen && (
        <div className="fixed inset-0 z-[1200] flex md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label={t('common.close')}
            className="absolute inset-0 bg-secondary/50"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="relative flex h-full w-72 max-w-[85%] flex-col justify-between bg-surface shadow-xl">
            <div className="min-h-0 overflow-y-auto">
              <div className="flex h-16 items-center justify-between border-b border-outline-variant px-5">
                <Logo />
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container"
                  aria-label={t('common.close')}
                >
                  <Icon name="close" className="text-[20px]" />
                </button>
              </div>
              <SideNav onNavigate={() => setMenuOpen(false)} />
            </div>
            {userBox}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[1000] flex h-16 items-center justify-between gap-3 border-b border-outline-variant bg-surface/95 px-4 backdrop-blur-sm lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container md:hidden"
              aria-label={t('nav.menu')}
              aria-expanded={menuOpen}
            >
              <Icon name="menu" className="text-[22px]" />
            </button>
            <h1 className="truncate font-display text-lg font-bold text-on-surface">
              {current?.label ?? t('app.name')}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {role && (
              <span className="hidden items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container px-3 py-1 text-xs font-semibold text-on-surface-variant sm:inline-flex">
                {t(`roles.${role}`)}
              </span>
            )}
            <NotificationBell />
            <LanguageSwitch />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-8">{children}</main>
        <footer className="mx-auto w-full max-w-7xl border-t border-outline-variant px-4 py-4 text-[11px] leading-relaxed text-outline lg:px-8">
          {t('footer.legal')}
        </footer>
      </div>
    </div>
  );
}
