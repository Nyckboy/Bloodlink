import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  api,
  ApiError,
  BloodType as BT,
  Center,
  Counts,
  ForecastRow,
  Stock,
  Suggestion,
  UrgentRequest
} from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { formatDateTime } from '../../lib/format';
import {
  BloodType,
  Button,
  Card,
  cx,
  Empty,
  ErrorBox,
  Icon,
  Input,
  Notice,
  PageTitle,
  Progress,
  Spinner,
  StatusBadge
} from '../../components/ui';
import { NeedBloodBanner } from '../../components/NeedBloodBanner';
import { CenterRegister } from './CenterRegister';
import { NewRequestForm, Prefill } from './NewRequestForm';
import { CenterCommunity } from './CenterCommunity';

export function CenterHome() {
  const { t } = useTranslation();
  const center = useAsync(async () => {
    try {
      return await api<Center>('/centers/mine');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  });
  if (center.error) return <ErrorBox error={center.error} onRetry={center.reload} />;
  if (center.data === undefined) return <Spinner />;
  if (center.data === null) return <CenterRegister onCreated={(c) => center.setData(c)} />;

  const c = center.data;
  if (c.status !== 'VERIFIED') {
    return (
      <div className="mx-auto max-w-2xl">
        <PageTitle title={c.name} subtitle={`${c.address}, ${c.city}`} />
        <Notice
          tone={c.status === 'PENDING' ? 'amber' : 'red'}
          action={
            <Button variant="secondary" size="sm" onClick={center.reload}>
              {t('common.retry')}
            </Button>
          }
        >
          <strong>{c.status === 'PENDING' ? t('center.pendingTitle') : t('center.rejectedTitle')}</strong>
          <p>
            {c.status === 'PENDING'
              ? t('center.pendingText', { name: c.name })
              : t('center.rejectedText', { reason: c.rejectionReason })}
          </p>
        </Notice>
      </div>
    );
  }
  return <CenterDashboard center={c} />;
}

function CenterDashboard({ center }: { center: Center }) {
  const { t } = useTranslation();
  const stocks = useAsync(() => api<Stock[]>('/stocks/mine'));
  const forecast = useAsync(() => api<ForecastRow[]>('/stocks/mine/forecast'));
  const suggestions = useAsync(() => api<Suggestion[]>('/requests/suggestions'));
  const requests = useAsync(() => api<(UrgentRequest & { counts: Counts })[]>('/requests'));
  const [form, setForm] = useState<Prefill | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const afterStockChange = async (lowAlert: boolean) => {
    await Promise.all([stocks.reload(), forecast.reload()]);
    if (lowAlert) {
      setMessage(t('center.lowAlert'));
      // stock.low travels through RabbitMQ: give request-service a moment to create the suggestion.
      setTimeout(() => void suggestions.reload(), 1200);
    }
  };

  return (
    <>
      <PageTitle
        title={center.name}
        subtitle={`${center.address}, ${center.city}`}
        actions={
          !form && (
            <Button onClick={() => setForm({ requiredTypes: [], unitsNeeded: 2, urgency: 'HIGH' })}>
              {t('center.newRequest')}
            </Button>
          )
        }
      />
      <div className="grid gap-6">
        {message && (
          <Notice
            tone="blue"
            action={
              <Button variant="ghost" size="sm" onClick={() => setMessage(null)}>
                ×
              </Button>
            }
          >
            {message}
          </Notice>
        )}

        {suggestions.data?.map((s) => (
          <Notice
            key={s.id}
            tone="amber"
            action={
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setForm({ ...s.prefill, suggestionId: s.id })}>
                  {t('center.publishPrefilled')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await api(`/requests/suggestions/${s.id}/dismiss`, { method: 'POST' });
                    await suggestions.reload();
                  }}
                >
                  {t('center.dismiss')}
                </Button>
              </div>
            }
          >
            {t('center.lowSuggestion', { type: s.bloodType, units: s.units, threshold: s.minThreshold })}
          </Notice>
        ))}

        {form && (
          <Card title={t('request.newTitle')} icon="campaign">
            <NewRequestForm
              key={form.suggestionId ?? 'new'}
              prefill={form}
              onCancel={() => setForm(null)}
              onDone={async (msg) => {
                setForm(null);
                setMessage(msg);
                await Promise.all([requests.reload(), suggestions.reload()]);
              }}
            />
          </Card>
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-on-surface">
                <Icon name="water_drop" className="text-[22px] text-primary" />
                {t('ui.center.stockTitle')}
              </h2>
              <p className="text-xs text-on-surface-variant">{t('ui.center.stockSubtitle')}</p>
            </div>
            <div className="flex gap-4 text-xs font-medium text-on-surface-variant">
              {(['HEALTHY', 'LOW', 'CRITICAL'] as const).map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span className={cx('h-2.5 w-2.5 rounded-full', DOT[k])} />
                  {t(`status.${k}`)}
                </span>
              ))}
            </div>
          </div>
          {stocks.error ? (
            <ErrorBox error={stocks.error} onRetry={stocks.reload} />
          ) : !stocks.data ? (
            <Spinner />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {stocks.data.map((s) => (
                <StockTile
                  key={s.bloodType}
                  stock={s}
                  forecast={forecast.data?.find((f) => f.bloodType === s.bloodType)}
                  onChanged={afterStockChange}
                  onPrefill={() =>
                    setForm({
                      requiredTypes: [s.bloodType],
                      unitsNeeded: Math.max(1, s.minThreshold - s.units),
                      urgency: s.status === 'CRITICAL' ? 'CRITICAL' : 'HIGH'
                    })
                  }
                />
              ))}
            </div>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-5">
          <Card
            title={t('soon.checkin.title')}
            subtitle={t('ui.center.checkinText')}
            icon="qr_code_scanner"
            className="lg:col-span-2"
            actions={<SoonPill />}
          >
            <div className="flex gap-2">
              <Input disabled placeholder={t('ui.center.codePlaceholder')} className="font-mono" />
              <Link to="/center/checkin">
                <Button variant="dark">{t('ui.center.find')}</Button>
              </Link>
            </div>
          </Card>
          <Card
            title={t('soon.centerAppointments.title')}
            subtitle={t('ui.center.appointmentsText')}
            icon="event"
            className="lg:col-span-3"
            actions={<SoonPill />}
          >
            <Link to="/center/appointments" className="text-sm font-semibold text-primary hover:underline">
              {t('ui.donor.open')} →
            </Link>
          </Card>
        </div>

        <Card
          flush
          title={t('center.requests')}
          subtitle={t('ui.center.requestsSubtitle')}
          icon="emergency"
          actions={
            !form && (
              <Button
                size="sm"
                onClick={() => setForm({ requiredTypes: [], unitsNeeded: 2, urgency: 'HIGH' })}
              >
                <Icon name="add" className="text-[16px]" />
                {t('center.newRequest')}
              </Button>
            )
          }
        >
          {requests.error ? (
            <div className="p-5">
              <ErrorBox error={requests.error} onRetry={requests.reload} />
            </div>
          ) : !requests.data ? (
            <Spinner />
          ) : requests.data.length === 0 ? (
            <Empty>{t('center.noRequests')}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-surface-container-low text-xs font-semibold text-on-surface-variant uppercase">
                  <tr>
                    <th className="px-5 py-3 text-start">{t('ui.center.cols.types')}</th>
                    <th className="px-3 py-3 text-start">{t('ui.center.cols.urgency')}</th>
                    <th className="px-3 py-3 text-start">{t('ui.center.cols.deadline')}</th>
                    <th className="px-3 py-3 text-start">{t('ui.center.cols.notified')}</th>
                    <th className="px-3 py-3 text-start">{t('ui.center.cols.progress')}</th>
                    <th className="px-5 py-3 text-end">{t('ui.center.cols.action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {requests.data.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-container-low">
                      <td className="px-5 py-3">
                        <span className="flex gap-1">
                          {r.requiredTypes.map((b) => (
                            <BloodType key={b} type={b} />
                          ))}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={r.status === 'OPEN' ? r.urgency : r.status} />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs whitespace-nowrap">
                        {formatDateTime(r.deadline)}
                      </td>
                      <td className="px-3 py-3 text-on-surface-variant">
                        {t('ui.center.notified', { count: r.notifiedCount })}
                      </td>
                      <td className="w-48 px-3 py-3">
                        <p className="mb-1 text-xs font-semibold">
                          {t('ui.center.units', { done: r.counts.donated, needed: r.unitsNeeded })}
                        </p>
                        <Progress value={r.counts.donated} max={r.unitsNeeded} tone="green" />
                      </td>
                      <td className="px-5 py-3 text-end">
                        <Link to={`/center/requests/${r.id}`}>
                          <Button size="sm" variant="dark">
                            {t('ui.center.follow')}
                            {r.counts.accepted > 0 && ` (${r.counts.accepted})`}
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <CenterCommunity />

        <NeedBloodBanner />
      </div>
    </>
  );
}

const DOT = { CRITICAL: 'bg-primary', LOW: 'bg-warning', HEALTHY: 'bg-success' };
const TAG = { CRITICAL: 'bg-primary', LOW: 'bg-warning', HEALTHY: 'bg-secondary' };
const BAR_TONE = { CRITICAL: 'red', LOW: 'amber', HEALTHY: 'green' } as const;

function SoonPill() {
  const { t } = useTranslation();
  return (
    <span className="rounded-full bg-warning-container px-2.5 py-0.5 text-xs font-semibold text-on-warning-container">
      {t('soon.short')}
    </span>
  );
}

function StockTile({
  stock,
  forecast,
  onChanged,
  onPrefill
}: {
  stock: Stock;
  forecast?: ForecastRow;
  onChanged: (lowAlert: boolean) => Promise<void>;
  onPrefill: () => void;
}) {
  const { t } = useTranslation();
  const [qty, setQty] = useState('1');
  const [threshold, setThreshold] = useState(String(stock.minThreshold));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (path: string, method: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ lowAlert: boolean }>(path, { method, body });
      await onChanged(res.lowAlert);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const move = (sign: 1 | -1) =>
    run('/stocks/mine/movements', 'POST', {
      bloodType: stock.bloodType,
      delta: sign * Math.max(1, Number(qty) || 1)
    });
  const saveThreshold = () =>
    Number(threshold) !== stock.minThreshold &&
    run(`/stocks/mine/${encodeURIComponent(stock.bloodType as BT)}/threshold`, 'PATCH', {
      minThreshold: Number(threshold)
    });

  const pct = Math.round((stock.units / Math.max(1, stock.minThreshold)) * 100);
  return (
    <div className="flex flex-col rounded-xl border border-outline-variant bg-surface p-4">
      <div className="flex items-start justify-between">
        <span
          className={cx('rounded-md px-2 py-1 font-mono text-sm font-bold text-white', TAG[stock.status])}
          dir="ltr"
        >
          {stock.bloodType}
        </span>
        <StatusBadge status={stock.status} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="font-display text-3xl font-extrabold whitespace-nowrap tabular-nums">
          {stock.units}{' '}
          <span className="text-sm font-normal text-on-surface-variant">{t('common.units')}</span>
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy || stock.units === 0}
            onClick={() => move(-1)}
            title={t('center.remove')}
            aria-label={t('center.remove')}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-outline-variant hover:bg-surface-container disabled:opacity-40"
          >
            <Icon name="remove" className="text-[16px]" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => move(1)}
            title={t('center.add')}
            aria-label={t('center.add')}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-outline-variant hover:bg-surface-container disabled:opacity-40"
          >
            <Icon name="add" className="text-[16px]" />
          </button>
        </div>
      </div>
      <div className="mt-2">
        <Progress value={stock.units} max={stock.minThreshold * 2} tone={BAR_TONE[stock.status]} />
      </div>
      <p className="mt-2 text-xs text-on-surface-variant">
        {t('ui.center.pct', { pct, threshold: stock.minThreshold })}
      </p>
      {forecast && (
        <p
          className={cx(
            'mt-0.5 flex items-center gap-1 text-xs',
            forecast.status === 'SHORTAGE_SOON' ? 'font-semibold text-primary' : 'text-on-surface-variant'
          )}
        >
          <Icon name={forecast.daysLeft === null ? 'trending_flat' : 'schedule'} className="text-[14px]" />
          {forecast.daysLeft === null
            ? t('forecast.stable')
            : `${t('forecast.daysLeft', { count: forecast.daysLeft })} · ${t('forecast.perDay', { count: forecast.dailyNeed })}`}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
        <label className="flex items-center gap-1.5">
          {t('center.quantity')}
          <Input
            aria-label={t('center.quantity')}
            type="number"
            min={1}
            max={500}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className="!w-12 !px-2 !py-0.5 text-xs"
          />
        </label>
        <label className="flex items-center gap-1.5">
          {t('center.threshold')}
          <Input
            type="number"
            min={0}
            max={1000}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            onBlur={saveThreshold}
            className="!w-14 !px-2 !py-0.5 text-xs"
          />
        </label>
      </div>
      {error && <p className="mt-2 text-xs text-primary">{error}</p>}
      <div className="mt-auto pt-3">
        {stock.status === 'HEALTHY' ? (
          <p className="rounded-lg bg-success-container py-2 text-center text-xs font-semibold text-on-success-container">
            {t('ui.center.above', { threshold: stock.minThreshold })}
          </p>
        ) : (
          <Button size="sm" className="w-full" onClick={onPrefill}>
            {t('ui.center.prefill')}
          </Button>
        )}
      </div>
    </div>
  );
}
