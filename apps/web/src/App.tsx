import { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Role, useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { Notice, Spinner } from './components/ui';
import { Landing } from './pages/Landing';
import { DonorHome } from './pages/donor/DonorHome';
import { DonorProfile } from './pages/donor/DonorProfile';
import { CenterHome } from './pages/center/CenterHome';
import { RequestDetail } from './pages/center/RequestDetail';
import { AdminHome } from './pages/admin/AdminHome';
import { CommunityPage } from './pages/community/CommunityPage';
import { CentersMap } from './pages/donor/CentersMap';
import { ComingSoon, SoonScreen } from './pages/ComingSoon';

const SOON_ROUTES: [string, Role, SoonScreen][] = [
  ['/donor/appointments', 'DONOR', 'appointments'],
  ['/donor/precheck', 'DONOR', 'precheck'],
  ['/donor/impact', 'DONOR', 'impact'],
  ['/center/checkin', 'CENTER_AGENT', 'checkin'],
  ['/center/appointments', 'CENTER_AGENT', 'centerAppointments'],
  ['/admin/audit', 'ADMIN', 'audit']
];

function homeFor(roles: Role[]) {
  if (roles.includes('ADMIN')) return '/admin';
  if (roles.includes('CENTER_AGENT')) return '/center';
  if (roles.includes('DONOR')) return '/donor';
  return '/no-role';
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useAuth();
  if (!user!.roles.includes(role)) return <Navigate to={homeFor(user!.roles)} replace />;
  return <>{children}</>;
}

export function App() {
  const { t } = useTranslation();
  const { ready, user } = useAuth();
  if (!ready)
    return (
      <div className="mx-auto max-w-6xl px-4">
        <Spinner />
      </div>
    );
  if (!user) return <Landing />;
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to={homeFor(user.roles)} replace />} />
        <Route
          path="/donor"
          element={
            <RequireRole role="DONOR">
              <DonorHome />
            </RequireRole>
          }
        />
        <Route
          path="/donor/profile"
          element={
            <RequireRole role="DONOR">
              <DonorProfile />
            </RequireRole>
          }
        />
        <Route
          path="/donor/centers"
          element={
            <RequireRole role="DONOR">
              <CentersMap />
            </RequireRole>
          }
        />
        <Route path="/community" element={<CommunityPage />} />
        <Route
          path="/center"
          element={
            <RequireRole role="CENTER_AGENT">
              <CenterHome />
            </RequireRole>
          }
        />
        <Route
          path="/center/requests/:id"
          element={
            <RequireRole role="CENTER_AGENT">
              <RequestDetail />
            </RequireRole>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireRole role="ADMIN">
              <AdminHome />
            </RequireRole>
          }
        />
        {/* Screens of the first web version that have no service yet */}
        {SOON_ROUTES.map(([path, role, screen]) => (
          <Route
            key={path}
            path={path}
            element={
              <RequireRole role={role}>
                <ComingSoon screen={screen} />
              </RequireRole>
            }
          />
        ))}
        <Route path="/no-role" element={<Notice tone="amber">{t('errors.noRole')}</Notice>} />
        <Route path="*" element={<Notice>{t('errors.notFound')}</Notice>} />
      </Routes>
    </Layout>
  );
}
