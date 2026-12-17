import { useSearchParams } from 'react-router-dom';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, CommunityWithAnswers, FeedItem, ReportReason } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useRealtime } from '../../lib/realtime';
import { formatDate, formatDateTime, formatKm } from '../../lib/format';
import {
  Badge,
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
import { NewCommunityForm } from './NewCommunityForm';

type Tab = 'feed' | 'mine' | 'new';

const directions = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/directions?to=${lat}%2C${lng}`;

export function CommunityPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const initial = params.get('tab');
  const [tab, setTab] = useState<Tab>(initial === 'mine' || initial === 'new' ? initial : 'feed');
  const [message, setMessage] = useState<string | null>(null);

  return (
    <>
      <PageTitle title={t('community.title')} subtitle={t('community.subtitle')} />
      <div className="mb-4">
        <Notice tone="amber">{t('community.legal')}</Notice>
      </div>
      <div
        className="mb-6 flex gap-1 rounded-xl border border-outline-variant bg-surface-container p-1"
        role="tablist"
      >
        {(['feed', 'mine', 'new'] as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              setMessage(null);
            }}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${tab === k ? 'bg-surface font-semibold text-on-surface shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            {t(`community.tabs.${k}`)}
          </button>
        ))}
      </div>
      {message && (
        <div className="mb-4">
          <Notice tone="green">{message}</Notice>
        </div>
      )}
      {tab === 'feed' && <Feed />}
      {tab === 'mine' && <Mine />}
      {tab === 'new' && (
        <NewCommunityForm
          onDone={(msg) => {
            setMessage(msg);
            setTab('mine');
          }}
          onCancel={() => setTab('feed')}
        />
      )}
    </>
  );
}

function Feed() {
  const { t } = useTranslation();
  const feed = useAsync(() => api<FeedItem[]>('/community/feed'));
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  useRealtime(
    'community.updated',
    useCallback(() => void feed.reload(), [feed.reload])
  );

  const respond = async (id: string, status: 'ACCEPTED' | 'DECLINED') => {
    setError(null);
    try {
      await api(`/community/${id}/responses`, { method: 'POST', body: { status } });
      await feed.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const report = async (id: string, reason: ReportReason) => {
    setReporting(null);
    try {
      await api(`/community/${id}/report`, { method: 'POST', body: { reason } });
      setInfo(t('community.reported'));
      await feed.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (feed.error) return <ErrorBox error={feed.error} onRetry={feed.reload} />;
  if (feed.loading && !feed.data) return <Spinner />;
  if (feed.data!.length === 0) return <Empty>{t('community.emptyFeed')}</Empty>;

  return (
    <div className="flex flex-col gap-4">
      {error && <Notice tone="red">{error}</Notice>}
      {info && <Notice tone="green">{info}</Notice>}
      {feed.data!.map((r) => {
        const coming =
          r.myResponse === 'ACCEPTED' || r.myResponse === 'ARRIVED' || r.myResponse === 'DONATED';
        return (
          <Card key={r.id}>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <BloodType type={r.bloodType} />
                <StatusBadge status={r.urgency} />
                {r.verified && <Badge tone="green">✓ {t('community.verified')}</Badge>}
                {r.alerted && <Badge tone="blue">{t('community.alerted')}</Badge>}
                {r.compatible === false && <Badge>{t('community.incompatible')}</Badge>}
                {r.distanceKm != null && (
                  <span className="text-sm text-slate-500">{formatKm(r.distanceKm)}</span>
                )}
              </div>
              <p className="text-sm text-slate-700">
                <strong>{t('community.patient')} :</strong> {r.patientName} ·{' '}
                <strong>{t('community.hospital')} :</strong> {r.hospitalName}
              </p>
              <p className="text-sm text-slate-700">
                <strong>{t('community.collectAt')} :</strong> {r.center.name}, {r.center.address} (
                {r.center.city})
              </p>
              <p className="text-sm text-slate-500">
                {t('donor.needed', { count: r.unitsNeeded, date: formatDate(r.deadline) })} ·{' '}
                {t('community.progress', {
                  donated: r.counts.donated,
                  needed: r.unitsNeeded,
                  accepted: r.counts.accepted + r.counts.arrived
                })}{' '}
                · {t('community.by', { name: r.requesterName })}
              </p>
              {r.notes && <p className="text-sm italic text-slate-600">« {r.notes} »</p>}

              {coming ? (
                <Notice
                  tone="green"
                  action={
                    <a
                      className="font-medium underline"
                      target="_blank"
                      rel="noreferrer"
                      href={directions(r.center.lat, r.center.lng)}
                    >
                      {t('donor.directions')}
                    </a>
                  }
                >
                  {t('community.accepted', { patient: r.patientName })}
                  {r.contactPhone && (
                    <>
                      {' '}
                      {t('community.familyPhone')} :{' '}
                      <a
                        dir="ltr"
                        className="font-medium underline"
                        href={`tel:${r.contactPhone.replace(/\s/g, '')}`}
                      >
                        {r.contactPhone}
                      </a>
                    </>
                  )}
                </Notice>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button disabled={r.compatible !== true} onClick={() => respond(r.id, 'ACCEPTED')}>
                    {t('community.accept')}
                  </Button>
                  <Button
                    variant={r.myResponse === 'DECLINED' ? 'secondary' : 'ghost'}
                    disabled={r.myResponse === 'DECLINED'}
                    onClick={() => respond(r.id, 'DECLINED')}
                  >
                    {t('community.decline')}
                  </Button>
                  {r.compatible === null && (
                    <span className="text-sm text-slate-500">{t('community.noProfile')}</span>
                  )}
                  <span className="flex-1" />
                  {reporting === r.id ? (
                    <span className="flex flex-wrap items-center gap-1 text-sm">
                      {t('community.reportTitle')}
                      {(['FAKE', 'MONEY', 'DUPLICATE', 'OTHER'] as ReportReason[]).map((reason) => (
                        <Button
                          key={reason}
                          size="sm"
                          variant="secondary"
                          onClick={() => report(r.id, reason)}
                        >
                          {t(`community.reasons.${reason}`)}
                        </Button>
                      ))}
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setReporting(r.id)}>
                      {t('community.report')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Mine() {
  const { t } = useTranslation();
  const mine = useAsync(() => api<CommunityWithAnswers[]>('/community/mine'));
  const [error, setError] = useState<string | null>(null);
  useRealtime(
    'community.updated',
    useCallback(() => void mine.reload(), [mine.reload])
  );

  const act = async (path: string, body?: unknown) => {
    setError(null);
    try {
      await api(path, { method: 'POST', body });
      await mine.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (mine.error) return <ErrorBox error={mine.error} onRetry={mine.reload} />;
  if (mine.loading && !mine.data) return <Spinner />;
  if (mine.data!.length === 0) return <Empty>{t('community.emptyMine')}</Empty>;

  return (
    <div className="flex flex-col gap-4">
      {error && <Notice tone="red">{error}</Notice>}
      {mine.data!.map((r) => (
        <Card
          key={r.id}
          title={
            <span className="flex flex-wrap items-center gap-2">
              <BloodType type={r.bloodType} /> {r.patientName} <StatusBadge status={r.status} />
              {r.verifiedAt && <Badge tone="green">✓ {t('community.verified')}</Badge>}
            </span>
          }
          actions={
            r.status === 'OPEN' || r.status === 'SUSPENDED' ? (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => act(`/community/${r.id}/close`, { reason: 'FULFILLED' })}
                >
                  {t('community.covered')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    window.confirm(t('community.cancelConfirm')) &&
                    act(`/community/${r.id}/close`, { reason: 'CANCELLED' })
                  }
                >
                  {t('community.cancelRequest')}
                </Button>
              </div>
            ) : undefined
          }
        >
          <p className="mb-1 text-sm text-slate-600">
            {r.hospitalName} · {t('community.collectAt')} {r.centerName} ·{' '}
            {t('donor.needed', { count: r.unitsNeeded, date: formatDate(r.deadline) })}
          </p>
          <p className="mb-3 text-sm text-slate-500">
            {t('center.notified', { count: r.notifiedCount })} ·{' '}
            {t('community.progress', {
              donated: r.counts.donated,
              needed: r.unitsNeeded,
              accepted: r.counts.accepted + r.counts.arrived
            })}
          </p>
          <h3 className="mb-2 text-sm font-semibold">{t('community.donors')}</h3>
          {r.responses.length === 0 ? (
            <p className="text-sm text-slate-500">{t('community.noDonors')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {r.responses.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 py-2">
                  <BloodType type={x.donorBloodType} />
                  <span className="font-medium">{x.donorFirstName}</span>
                  {x.donorPhone && (
                    <a
                      dir="ltr"
                      className="text-sm underline"
                      href={`tel:${x.donorPhone.replace(/\s/g, '')}`}
                    >
                      {x.donorPhone}
                    </a>
                  )}
                  <StatusBadge status={x.status} />
                  <span className="text-xs text-slate-400">{formatDateTime(x.respondedAt)}</span>
                  <span className="flex-1" />
                  {x.status === 'ACCEPTED' && r.status === 'OPEN' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => act(`/community/${r.id}/responses/${x.id}/arrived`)}
                    >
                      {t('community.markArrived')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );
}
