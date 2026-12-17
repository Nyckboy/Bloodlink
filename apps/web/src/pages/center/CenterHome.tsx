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
  Empty,
  ErrorBox,
  Input,
  Notice,
  PageTitle,
  Spinner,
  StatusBadge
} from '../../components/ui';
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

        <Card
          title={t('center.stock')}
          icon="water_drop"
          actions={<span className="max-w-md text-xs text-slate-500">{t('forecast.hint')}</span>}
        >
          {stocks.error ? (
            <ErrorBox error={stocks.error} onRetry={stocks.reload} />
          ) : !stocks.data ? (
            <Spinner />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {stocks.data.map((s) => (
                <StockTile
                  key={s.bloodType}
                  stock={s}
                  forecast={forecast.data?.find((f) => f.bloodType === s.bloodType)}
                  onChanged={afterStockChange}
                />
              ))}
            </div>
          )}
        </Card>

        <Card title={t('center.requests')} icon="emergency">
          {requests.error ? (
            <ErrorBox error={requests.error} onRetry={requests.reload} />
          ) : !requests.data ? (
            <Spinner />
          ) : requests.data.length === 0 ? (
            <Empty>{t('center.noRequests')}</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {requests.data.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/center/requests/${r.id}`}
                    className="-mx-2 flex flex-wrap items-center gap-3 rounded-lg px-2 py-3 hover:bg-slate-50"
                  >
                    <span className="flex gap-1">
                      {r.requiredTypes.map((b) => (
                        <BloodType key={b} type={b} />
                      ))}
                    </span>
                    <StatusBadge status={r.status} />
                    {r.status === 'OPEN' && <StatusBadge status={r.urgency} />}
                    <span className="text-sm text-slate-600">
                      {t('center.progress', { donated: r.counts.donated, needed: r.unitsNeeded })}
                    </span>
                    <span className="text-sm text-slate-500">
                      · {t('center.notified', { count: r.notifiedCount })}
                    </span>
                    <span className="ms-auto text-sm text-slate-500">{formatDateTime(r.deadline)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <CenterCommunity />
      </div>
    </>
  );
}

const TILE_TONE = {
  CRITICAL: 'border-red-300 bg-red-50',
  LOW: 'border-amber-300 bg-amber-50',
  HEALTHY: 'border-slate-200 bg-white'
};

function StockTile({
  stock,
  forecast,
  onChanged
}: {
  stock: Stock;
  forecast?: ForecastRow;
  onChanged: (lowAlert: boolean) => Promise<void>;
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

  return (
    <div className={`rounded-xl border p-4 ${TILE_TONE[stock.status]}`}>
      <div className="flex items-start justify-between">
        <BloodType type={stock.bloodType} size="lg" />
        <StatusBadge status={stock.status} />
      </div>
      <p className="mt-3 text-3xl font-bold tabular-nums">
        {stock.units} <span className="text-sm font-normal text-slate-500">{t('common.units')}</span>
      </p>
      {forecast && (
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          {t('forecast.title')} :{' '}
          {forecast.daysLeft === null ? (
            t('forecast.stable')
          ) : (
            <>
              <StatusBadge status={forecast.status} />
              <span>{t('forecast.daysLeft', { count: forecast.daysLeft })}</span>
              <span>· {t('forecast.perDay', { count: forecast.dailyNeed })}</span>
            </>
          )}
        </p>
      )}
      <div className="mt-3 flex items-center gap-1.5">
        <Input
          aria-label={t('center.quantity')}
          type="number"
          min={1}
          max={500}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          className="!w-16 !px-2 !py-1 text-sm"
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => move(1)}
          title={t('center.add')}
          className="!px-3 text-base"
          aria-label={t('center.add')}
        >
          +
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || stock.units === 0}
          onClick={() => move(-1)}
          title={t('center.remove')}
          className="!px-3 text-base"
          aria-label={t('center.remove')}
        >
          −
        </Button>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
        {t('center.threshold')}
        <Input
          type="number"
          min={0}
          max={1000}
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
          onBlur={saveThreshold}
          className="!w-16 !px-2 !py-0.5 text-xs"
        />
      </label>
      {error && <p className="mt-2 text-xs text-primary">{error}</p>}
    </div>
  );
}
