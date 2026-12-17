import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, CommunityWithAnswers } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useRealtime } from '../../lib/realtime';
import { formatDate } from '../../lib/format';
import {
  Badge,
  BloodType,
  Button,
  Card,
  Empty,
  ErrorBox,
  Notice,
  Spinner,
  StatusBadge
} from '../../components/ui';

/** Patient requests whose blood is collected at this centre: verify, confirm donations, not eligible. */
export function CenterCommunity() {
  const { t } = useTranslation();
  const list = useAsync(() => api<CommunityWithAnswers[]>('/community/center'));
  const [error, setError] = useState<string | null>(null);
  useRealtime(
    'community.updated',
    useCallback(() => void list.reload(), [list.reload])
  );

  const act = async (path: string) => {
    setError(null);
    try {
      await api(path, { method: 'POST' });
      await list.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card title={t('community.centerTitle')} icon="volunteer_activism">
      {error && (
        <div className="mb-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      {list.error ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Spinner />
      ) : list.data.length === 0 ? (
        <Empty>{t('community.centerEmpty')}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.data.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <BloodType type={r.bloodType} />
                <StatusBadge status={r.status} />
                {r.status === 'OPEN' && <StatusBadge status={r.urgency} />}
                <span className="font-medium">{r.patientName}</span>
                <span className="text-sm text-slate-500">· {r.hospitalName}</span>
                {r.verifiedAt ? (
                  <Badge tone="green">✓ {t('community.verified')}</Badge>
                ) : (
                  r.status === 'OPEN' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      title={t('community.verifyHint')}
                      onClick={() => act(`/community/${r.id}/verify`)}
                    >
                      {t('community.verify')}
                    </Button>
                  )
                )}
              </div>
              <p className="text-sm text-slate-600">
                {t('donor.needed', { count: r.unitsNeeded, date: formatDate(r.deadline) })} ·{' '}
                {t('center.progress', { donated: r.counts.donated, needed: r.unitsNeeded })} ·{' '}
                <bdi dir="ltr">{r.contactPhone}</bdi>
              </p>
              {r.responses.length > 0 && (
                <ul className="flex flex-col gap-1.5 ps-2">
                  {r.responses.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <BloodType type={x.donorBloodType} />
                      <span className="font-medium">{x.donorFirstName}</span>
                      <StatusBadge status={x.status} />
                      {(x.status === 'ACCEPTED' || x.status === 'ARRIVED') && (
                        <span className="flex gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => act(`/community/${r.id}/responses/${x.id}/confirm`)}
                          >
                            {t('request.confirm')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => act(`/community/${r.id}/responses/${x.id}/not-eligible`)}
                          >
                            {t('request.notEligible')}
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
