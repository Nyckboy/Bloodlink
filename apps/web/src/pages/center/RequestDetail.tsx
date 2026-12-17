import { useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, Counts, DonorResponse, UrgentRequest } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useRealtime } from '../../lib/realtime';
import { formatDateTime, formatKm } from '../../lib/format';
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

type Detail = UrgentRequest & { counts: Counts; responses: DonorResponse[] };

export function RequestDetail() {
  const { id } = useParams();
  const { t } = useTranslation();
  const req = useAsync(() => api<Detail>(`/requests/${id}`), [id]);
  // Donors' answers appear live (notification-service pushes request.updated to the centre's agents)
  useRealtime<{ requestId: string }>(
    'request.updated',
    useCallback((e) => e.requestId === id && void req.reload(), [id, req.reload])
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (path: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method: 'POST' });
      await req.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (req.error) return <ErrorBox error={req.error} onRetry={req.reload} />;
  if (!req.data) return <Spinner />;
  const r = req.data;
  const stats: [keyof Counts, string][] = [
    ['accepted', t('request.counts.accepted')],
    ['arrived', t('request.counts.arrived')],
    ['donated', t('request.counts.donated')],
    ['declined', t('request.counts.declined')]
  ];

  return (
    <>
      <PageTitle
        title={
          <span className="flex flex-wrap items-center gap-2">
            {t('request.detail')}{' '}
            {r.requiredTypes.map((b) => (
              <BloodType key={b} type={b} />
            ))}
          </span>
        }
        subtitle={`${t('request.deadline')} : ${formatDateTime(r.deadline)}${r.notes ? ` — ${r.notes}` : ''}`}
        actions={
          <div className="flex gap-2">
            <Link to="/center">
              <Button variant="ghost">{t('common.back')}</Button>
            </Link>
            {r.status === 'OPEN' && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => window.confirm(t('request.cancelConfirm')) && act(`/requests/${r.id}/cancel`)}
              >
                {t('request.cancel')}
              </Button>
            )}
          </div>
        }
      />
      <div className="grid gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={r.status} />
          <StatusBadge status={r.urgency} />
          <span className="text-sm text-slate-600">
            {t('center.progress', { donated: r.counts.donated, needed: r.unitsNeeded })} ·{' '}
            {t('center.notified', { count: r.notifiedCount })}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map(([k, label]) => (
            <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">{label}</p>
              <p className="text-2xl font-bold tabular-nums">{r.counts[k]}</p>
            </div>
          ))}
        </div>
        {error && <Notice tone="red">{error}</Notice>}
        <Card
          title={t('request.responses')}
          icon="groups"
          actions={<span className="text-xs text-slate-500">{t('request.privacy')}</span>}
        >
          {r.responses.length === 0 ? (
            <Empty>{t('request.noResponses')}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-start text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th className="py-2 text-start font-medium">{t('request.donor')}</th>
                    <th className="py-2 text-start font-medium">{t('request.distance')}</th>
                    <th className="py-2 text-start font-medium">{t('request.status')}</th>
                    <th className="py-2 text-end font-medium">{t('request.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {r.responses.map((resp) => (
                    <tr key={resp.id}>
                      <td className="py-3">
                        <span className="flex items-center gap-2">
                          <BloodType type={resp.bloodType} />
                          <span className="font-mono text-xs text-slate-500" dir="ltr">
                            #{resp.donorId.slice(0, 8)}
                          </span>
                        </span>
                      </td>
                      <td className="py-3">{formatKm(resp.distanceKm)}</td>
                      <td className="py-3">
                        <StatusBadge status={resp.status} />
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {resp.status === 'ACCEPTED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => act(`/requests/${r.id}/responses/${resp.id}/arrived`)}
                            >
                              {t('request.arrived')}
                            </Button>
                          )}
                          {(resp.status === 'ACCEPTED' || resp.status === 'ARRIVED') && (
                            <>
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => act(`/requests/${r.id}/responses/${resp.id}/confirm`)}
                              >
                                {t('request.confirm')}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() => act(`/requests/${r.id}/responses/${resp.id}/not-eligible`)}
                              >
                                {t('request.notEligible')}
                              </Button>
                            </>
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
      </div>
    </>
  );
}
