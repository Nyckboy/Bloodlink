import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, Center, Stock, StockStatus } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { formatDate } from '../../lib/format';
import {
  Button,
  Card,
  cx,
  Empty,
  Icon,
  ErrorBox,
  Notice,
  PageTitle,
  Progress,
  Spinner,
  StatCard,
  StatusBadge
} from '../../components/ui';
import { Link } from 'react-router-dom';
import { NeedBloodBanner } from '../../components/NeedBloodBanner';
import { ModerationQueue } from './ModerationQueue';

type Overview = {
  national: {
    bloodType: Stock['bloodType'];
    units: number;
    minThreshold: number;
    status: StockStatus;
    centersBelowThreshold: number;
  }[];
  centers: { id: string; name: string; city: string; stocks: Stock[] }[];
};
const TABS = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
const BAR = { CRITICAL: 'bg-primary', LOW: 'bg-warning', HEALTHY: 'bg-success' };
const coverage = (stocks: { units: number; minThreshold: number }[]) =>
  stocks.length === 0
    ? 0
    : Math.round(
        (stocks.reduce((sum, x) => sum + Math.min(2, x.units / Math.max(1, x.minThreshold)), 0) /
          stocks.length) *
          50
      );
const toneOf = (pct: number) => (pct >= 50 ? 'green' : pct >= 35 ? 'amber' : 'red');
const CELL = {
  CRITICAL: 'bg-primary-container text-on-primary-container',
  LOW: 'bg-warning-container text-on-warning-container',
  HEALTHY: 'text-on-surface'
};

export function AdminHome() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<(typeof TABS)[number]>('PENDING');
  const centers = useAsync(() => api<Center[]>(`/centers?status=${tab}`), [tab]);
  const overview = useAsync(() => api<Overview>('/stocks/overview'));
  const counts = useAsync(async () => {
    const [verified, pending] = await Promise.all([
      api<Center[]>('/centers?status=VERIFIED'),
      api<Center[]>('/centers?status=PENDING')
    ]);
    return { verified: verified.length, pending: pending.length };
  });
  const [error, setError] = useState<string | null>(null);

  const decide = async (c: Center, status: 'VERIFIED' | 'REJECTED') => {
    const reason = status === 'REJECTED' ? window.prompt(t('admin.rejectReason')) : undefined;
    if (status === 'REJECTED' && !reason) return;
    setError(null);
    try {
      await api(`/centers/${c.id}/status`, { method: 'PATCH', body: { status, ...(reason && { reason }) } });
      await Promise.all([centers.reload(), overview.reload(), counts.reload()]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const national = overview.data?.national ?? [];
  const health = coverage(national);
  const below = national.filter((n) => n.status !== 'HEALTHY').length;

  return (
    <div className="space-y-6">
      <PageTitle
        title={t('admin.title')}
        actions={
          <span className="flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1 text-xs font-semibold text-on-surface-variant">
            <Icon name="shield" className="text-[16px]" />
            {t('roles.ADMIN')}
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t('ui.admin.kpiVerified')}
          value={counts.data?.verified ?? '…'}
          icon="verified"
          tone="green"
        />
        <StatCard
          label={t('ui.admin.kpiPending')}
          value={counts.data?.pending ?? '…'}
          icon="pending_actions"
          tone={counts.data?.pending ? 'amber' : 'gray'}
        />
        <StatCard
          label={t('ui.admin.kpiHealth')}
          value={overview.data ? `${health} %` : '…'}
          hint={t('ui.admin.kpiHealthHint')}
          icon="monitor_heart"
          tone={toneOf(health)}
        />
        <StatCard
          label={t('ui.admin.kpiBelow')}
          value={overview.data ? below : '…'}
          hint={t('ui.admin.kpiBelowHint')}
          icon="warning"
          tone={below > 0 ? 'red' : 'green'}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card
          title={t('admin.national')}
          subtitle={t('ui.admin.nationalSubtitle')}
          icon="bloodtype"
          className="lg:col-span-3"
          actions={<span className="font-mono text-xs text-outline">{t('ui.admin.target')}</span>}
        >
          {overview.error ? (
            <ErrorBox error={overview.error} onRetry={overview.reload} />
          ) : !overview.data ? (
            <Spinner />
          ) : (
            <div className="flex h-56 items-end gap-3 border-b border-outline-variant" dir="ltr">
              {national.map((n) => {
                const pct = Math.round((n.units / Math.max(1, n.minThreshold)) * 100);
                return (
                  <div
                    key={n.bloodType}
                    className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                    title={`${n.units} / ${n.minThreshold} ${t('common.units')}`}
                  >
                    <span className="text-[10px] font-semibold text-on-surface-variant">{pct}%</span>
                    <div
                      className={cx('w-full max-w-10 rounded-t-md', BAR[n.status])}
                      style={{ height: `${Math.max(3, Math.min(100, pct / 2))}%` }}
                    />
                    <span className="pt-1 pb-2 font-mono text-xs font-bold">{n.bloodType}</span>
                  </div>
                );
              })}
            </div>
          )}
          {national.some((n) => n.centersBelowThreshold > 0) && (
            <p className="mt-3 text-xs text-on-surface-variant">
              {national
                .filter((n) => n.centersBelowThreshold > 0)
                .map(
                  (n) => `${n.bloodType} : ${t('admin.belowThreshold', { count: n.centersBelowThreshold })}`
                )
                .join(' · ')}
            </p>
          )}
        </Card>

        <Card
          title={t('ui.admin.regionalTitle')}
          subtitle={t('ui.admin.regionalSubtitle')}
          icon="map"
          className="lg:col-span-2"
        >
          {!overview.data ? (
            <Spinner />
          ) : overview.data.centers.length === 0 ? (
            <Empty>{t('admin.noCenters')}</Empty>
          ) : (
            <ul className="space-y-4">
              {overview.data.centers.map((c) => {
                const pct = coverage(c.stocks);
                return (
                  <li key={c.id}>
                    <div className="mb-1.5 flex justify-between gap-3 text-sm">
                      <span className="font-semibold">{c.name}</span>
                      <span className="font-mono text-xs">{pct}%</span>
                    </div>
                    <Progress value={pct} max={100} tone={toneOf(pct)} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card
        flush
        title={t('admin.centers')}
        subtitle={t('ui.admin.validationSubtitle')}
        icon="verified"
        actions={
          <div className="flex gap-1 rounded-lg border border-outline-variant bg-surface-container p-1">
            {TABS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTab(s)}
                className={cx(
                  'cursor-pointer rounded-md px-3 py-1 text-sm',
                  tab === s ? 'bg-surface font-semibold shadow-sm' : 'text-on-surface-variant'
                )}
              >
                {t(`admin.tabs.${s}`)}
                {s === 'PENDING' && counts.data?.pending ? ` (${counts.data.pending})` : ''}
              </button>
            ))}
          </div>
        }
      >
        {error && (
          <div className="px-5 pt-4">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        {centers.error ? (
          <div className="p-5">
            <ErrorBox error={centers.error} onRetry={centers.reload} />
          </div>
        ) : !centers.data ? (
          <Spinner />
        ) : centers.data.length === 0 ? (
          <Empty>{t('admin.noCenters')}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface-container-low text-xs font-semibold text-on-surface-variant uppercase">
                <tr>
                  <th className="px-5 py-3 text-start">{t('ui.admin.cols.name')}</th>
                  <th className="px-3 py-3 text-start">{t('ui.admin.cols.address')}</th>
                  <th className="px-3 py-3 text-start">{t('ui.admin.cols.gps')}</th>
                  <th className="px-3 py-3 text-start">{t('ui.admin.cols.status')}</th>
                  <th className="px-5 py-3 text-end">{t('ui.admin.cols.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {centers.data.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-3">
                      <p className="font-semibold">{c.name}</p>
                      <p className="text-xs text-on-surface-variant">{formatDate(c.createdAt)}</p>
                    </td>
                    <td className="px-3 py-3 text-xs text-on-surface-variant">
                      {c.address}, {c.city}
                      {c.rejectionReason && <span className="block text-primary">{c.rejectionReason}</span>}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs whitespace-nowrap" dir="ltr">
                      {c.lat.toFixed(4)}, {c.lng.toFixed(4)}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        {c.status !== 'VERIFIED' && (
                          <Button
                            size="sm"
                            className="!bg-success hover:!bg-on-success-container"
                            onClick={() => decide(c, 'VERIFIED')}
                          >
                            {t('admin.verify')}
                          </Button>
                        )}
                        {c.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="!text-primary"
                            onClick={() => decide(c, 'REJECTED')}
                          >
                            {t('admin.reject')}
                          </Button>
                        )}
                        {c.status === 'VERIFIED' && (
                          <span className="text-xs text-outline">{t('ui.admin.processed')}</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ModerationQueue />

      {overview.data && overview.data.centers.length > 0 && (
        <Card title={t('admin.perCenter')} icon="domain">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-outline-variant text-on-surface-variant">
                  <th className="py-2 text-start font-medium">{t('center.name')}</th>
                  {national.map((n) => (
                    <th key={n.bloodType} className="py-2 text-center font-mono font-medium" dir="ltr">
                      {n.bloodType}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {overview.data.centers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pe-3">
                      <p className="font-medium">{c.name}</p>
                      <p className="text-xs text-on-surface-variant">{c.city}</p>
                    </td>
                    {c.stocks.map((s) => (
                      <td key={s.bloodType} className="py-2 text-center">
                        <span
                          className={`inline-block min-w-10 rounded px-1.5 py-0.5 tabular-nums ${CELL[s.status]}`}
                        >
                          {s.units}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card
        title={t('soon.audit.title')}
        subtitle={t('ui.admin.auditText')}
        icon="receipt_long"
        actions={
          <Link to="/admin/audit">
            <Button size="sm" variant="secondary">
              {t('ui.admin.open')}
            </Button>
          </Link>
        }
      >
        <p className="text-xs text-on-surface-variant">{t('soon.short')}</p>
      </Card>

      <NeedBloodBanner />
    </div>
  );
}
