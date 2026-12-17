import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, Center, Stock, StockStatus } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { formatDate } from '../../lib/format';
import {
  BloodType,
  Button,
  Card,
  Empty,
  ErrorBox,
  Notice,
  PageTitle,
  Spinner,
  StatusBadge
} from '../../components/ui';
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
const BAR = { CRITICAL: 'bg-primary', LOW: 'bg-amber-500', HEALTHY: 'bg-emerald-600' };
const CELL = {
  CRITICAL: 'bg-red-100 text-primary-dark',
  LOW: 'bg-amber-100 text-amber-800',
  HEALTHY: 'text-slate-700'
};

export function AdminHome() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<(typeof TABS)[number]>('PENDING');
  const centers = useAsync(() => api<Center[]>(`/centers?status=${tab}`), [tab]);
  const overview = useAsync(() => api<Overview>('/stocks/overview'));
  const [error, setError] = useState<string | null>(null);

  const decide = async (c: Center, status: 'VERIFIED' | 'REJECTED') => {
    const reason = status === 'REJECTED' ? window.prompt(t('admin.rejectReason')) : undefined;
    if (status === 'REJECTED' && !reason) return;
    setError(null);
    try {
      await api(`/centers/${c.id}/status`, { method: 'PATCH', body: { status, ...(reason && { reason }) } });
      await Promise.all([centers.reload(), overview.reload()]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const max = Math.max(
    1,
    ...(overview.data?.national.map((n) => Math.max(n.units, n.minThreshold * 2)) ?? [1])
  );

  return (
    <>
      <PageTitle title={t('admin.title')} />
      <div className="grid gap-6">
        <Card
          title={t('admin.centers')}
          icon="verified"
          actions={
            <div className="flex gap-1 rounded-lg border border-outline-variant bg-surface-container p-1">
              {TABS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTab(s)}
                  className={`rounded-md px-3 py-1 text-sm ${tab === s ? 'bg-white font-medium shadow-sm' : 'text-slate-600'}`}
                >
                  {t(`admin.tabs.${s}`)}
                </button>
              ))}
            </div>
          }
        >
          {error && (
            <div className="mb-3">
              <Notice tone="red">{error}</Notice>
            </div>
          )}
          {centers.error ? (
            <ErrorBox error={centers.error} onRetry={centers.reload} />
          ) : !centers.data ? (
            <Spinner />
          ) : centers.data.length === 0 ? (
            <Empty>{t('admin.noCenters')}</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {centers.data.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{c.name}</p>
                    <p className="text-sm text-slate-500">
                      {c.address}, {c.city} · {formatDate(c.createdAt)}
                      {c.rejectionReason && ` · ${c.rejectionReason}`}
                    </p>
                  </div>
                  <StatusBadge status={c.status} />
                  {c.status !== 'VERIFIED' && (
                    <Button size="sm" onClick={() => decide(c, 'VERIFIED')}>
                      {t('admin.verify')}
                    </Button>
                  )}
                  {c.status === 'PENDING' && (
                    <Button size="sm" variant="danger" onClick={() => decide(c, 'REJECTED')}>
                      {t('admin.reject')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <ModerationQueue />

        <Card title={t('admin.national')} icon="bloodtype">
          {overview.error ? (
            <ErrorBox error={overview.error} onRetry={overview.reload} />
          ) : !overview.data ? (
            <Spinner />
          ) : (
            <div className="grid gap-3">
              {overview.data.national.map((n) => (
                <div key={n.bloodType} className="grid grid-cols-[3rem_1fr_auto] items-center gap-3">
                  <BloodType type={n.bloodType} />
                  <div className="relative h-6 rounded-md bg-slate-100" dir="ltr">
                    <div
                      className={`h-6 rounded-md ${BAR[n.status]}`}
                      style={{ width: `${(n.units / max) * 100}%` }}
                    />
                    <div
                      className="absolute top-0 h-6 border-s-2 border-dashed border-slate-500"
                      style={{ left: `${(n.minThreshold / max) * 100}%` }}
                      title={t('center.threshold')}
                    />
                  </div>
                  <span className="w-48 text-end text-sm tabular-nums">
                    <strong>{n.units}</strong> / {n.minThreshold} {t('common.units')}
                    {n.centersBelowThreshold > 0 && (
                      <span className="block text-xs text-primary">
                        {t('admin.belowThreshold', { count: n.centersBelowThreshold })}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {overview.data && overview.data.centers.length > 0 && (
          <Card title={t('admin.perCenter')} icon="domain">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start font-medium">{t('center.name')}</th>
                    {overview.data.national.map((n) => (
                      <th key={n.bloodType} className="py-2 text-center font-medium" dir="ltr">
                        {n.bloodType}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.data.centers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 pe-3">
                        <p className="font-medium">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.city}</p>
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
      </div>
    </>
  );
}
