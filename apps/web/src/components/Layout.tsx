import { ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { disconnectRealtime } from '../lib/realtime';
import { NotificationBell } from './NotificationBell';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 text-lg font-bold text-red-700">
      <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
        <path fill="currentColor" d="M12 2C8 7 5 10.5 5 14a7 7 0 0 0 14 0c0-3.5-3-7-7-12z" />
      </svg>
      BloodLink
    </Link>
  );
}

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => i18n.changeLanguage(i18n.language === 'ar' ? 'fr' : 'ar')}
      className="rounded-lg px-2.5 py-1.5 text-sm text-stone-700 hover:bg-stone-100"
    >
      {t('nav.language')}
    </button>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const links: { to: string; label: string }[] = [];
  if (user?.roles.includes('DONOR'))
    links.push(
      { to: '/donor', label: t('nav.dashboard') },
      { to: '/donor/centers', label: t('nav.centersMap') },
      { to: '/donor/profile', label: t('nav.profile') }
    );
  if (user?.roles.includes('CENTER_AGENT')) links.push({ to: '/center', label: t('nav.myCenter') });
  if (user?.roles.includes('ADMIN')) links.push({ to: '/admin', label: t('admin.title') });
  // Everyone can ask blood for a patient
  if (user) links.push({ to: '/community', label: t('nav.community') });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-[1000] border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Logo />
          <nav className="flex flex-1 flex-wrap gap-1">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-red-50 text-red-800' : 'text-stone-600 hover:bg-stone-100'}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-sm">
            <NotificationBell />
            <LanguageSwitch />
            <span className="hidden text-stone-500 sm:inline">{user?.name}</span>
            <button
              type="button"
              onClick={() => {
                disconnectRealtime();
                logout();
              }}
              className="rounded-lg px-2.5 py-1.5 text-stone-700 hover:bg-stone-100"
            >
              {t('nav.logout')}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
