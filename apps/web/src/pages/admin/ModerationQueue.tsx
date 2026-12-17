import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ModerationItem } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { formatDate } from '../../lib/format';
import { Badge, BloodType, Button, Card, Empty, ErrorBox, Notice, Spinner } from '../../components/ui';

/** Community requests suspended after reports (3, or 1 for money): restore or remove. */
export function ModerationQueue() {
  const { t } = useTranslation();
  const queue = useAsync(() => api<ModerationItem[]>('/community/moderation'));
  const [error, setError] = useState<string | null>(null);

  const moderate = async (id: string, action: 'RESTORE' | 'REMOVE') => {
    if (action === 'REMOVE' && !window.confirm(t('moderation.removeConfirm'))) return;
    setError(null);
    try {
      await api(`/community/${id}/moderation`, { method: 'POST', body: { action } });
      await queue.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card title={t('moderation.title')} icon="gavel">
      {error && (
        <div className="mb-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      {queue.error ? (
        <ErrorBox error={queue.error} onRetry={queue.reload} />
      ) : !queue.data ? (
        <Spinner />
      ) : queue.data.length === 0 ? (
        <Empty>{t('moderation.empty')}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {queue.data.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <BloodType type={r.bloodType} />
                <span className="font-medium">{r.patientName}</span>
                <span className="text-sm text-slate-500">
                  · {r.hospitalName} · {r.centerName} · {formatDate(r.createdAt)}
                </span>
                <Badge tone="amber">{t('moderation.reports', { count: r.reports.length })}</Badge>
                {[...new Set(r.reports.map((x) => x.reason))].map((reason) => (
                  <Badge key={reason} tone={reason === 'MONEY' ? 'red' : 'gray'}>
                    {t(`community.reasons.${reason}`)}
                  </Badge>
                ))}
              </div>
              {r.notes && <p className="text-sm italic text-slate-600">« {r.notes} »</p>}
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => moderate(r.id, 'RESTORE')}>
                  {t('moderation.restore')}
                </Button>
                <Button size="sm" variant="danger" onClick={() => moderate(r.id, 'REMOVE')}>
                  {t('moderation.remove')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
