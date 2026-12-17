import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, ApiError, Donation, Donor, DonorAlert } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { formatDate, formatKm } from '../../lib/format';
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
import { DonorProfileForm, ProfileValues } from './DonorProfileForm';

const RADII = [5, 10, 20] as const;

export function DonorHome() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const me = useAsync(async () => {
    try {
      return await api<Donor>('/donors/me');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null; // no profile yet
      throw err;
    }
  });

  if (me.loading && me.data === undefined) return <Spinner />;
  if (me.error) return <ErrorBox error={me.error} onRetry={me.reload} />;

  if (me.data === null) {
    const create = async (values: ProfileValues) => {
      me.setData(await api<Donor>('/donors/me', { method: 'POST', body: { ...values, consent: true } }));
    };
    return (
      <div className="mx-auto max-w-3xl">
        <PageTitle title={t('profile.createTitle')} subtitle={t('profile.createText')} />
        <Card>
          <DonorProfileForm
            mode="create"
            initial={{ firstName: user?.firstName ?? '', lastName: user?.lastName ?? '' }}
            onSubmit={create}
          />
        </Card>
      </div>
    );
  }

  const donor = me.data!;
  return (
    <>
      <PageTitle
        title={t('donor.welcome', { name: donor.firstName })}
        actions={
          <Link to="/donor/profile">
            <Button variant="secondary">{t('donor.editProfile')}</Button>
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid gap-6 lg:col-span-2">
          <EligibilityCard donor={donor} />
          <AlertsCard />
          <HistoryCard />
        </div>
        <AvailabilityCard donor={donor} onChange={(d) => me.setData(d)} />
      </div>
    </>
  );
}

function EligibilityCard({ donor }: { donor: Donor }) {
  const { t } = useTranslation();
  const e = donor.eligibility;
  const waiting = !e.eligible && e.reasons.length === 1 && e.reasons[0] === 'RECOVERY_PERIOD';
  const tone = e.eligible
    ? 'border-emerald-200 bg-emerald-50'
    : waiting
      ? 'border-amber-200 bg-amber-50'
      : 'border-slate-200 bg-white';
  return (
    <section className={`flex items-center gap-5 rounded-xl border p-5 ${tone}`}>
      {donor.bloodType ? <BloodType type={donor.bloodType} size="lg" /> : <span className="text-3xl">?</span>}
      <div>
        <h2 className="text-lg font-semibold">
          {e.eligible
            ? t('donor.eligibleTitle')
            : waiting
              ? t('donor.waitTitle', { count: e.daysRemaining })
              : t('donor.notEligibleTitle')}
        </h2>
        {e.eligible && <p className="text-sm text-slate-700">{t('donor.eligibleText')}</p>}
        {waiting && (
          <p className="text-sm text-slate-700">
            {t('donor.waitText', { date: formatDate(e.nextEligibleDate) })}
          </p>
        )}
        {!e.eligible && !waiting && (
          <ul className="mt-1 list-inside list-disc text-sm text-slate-700">
            {e.reasons.map((r) => (
              <li key={r}>{t(`donor.reasons.${r}`, { max: e.maxDonationsPerYear })}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function AvailabilityCard({ donor, onChange }: { donor: Donor; onChange: (d: Donor) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = async (patch: { available?: boolean; alertRadiusKm?: number }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ available: boolean; alertRadiusKm: number }>('/donors/me/availability', {
        method: 'PATCH',
        body: patch
      });
      onChange({ ...donor, ...res });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('donor.availability')} icon="tune" className="h-fit">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm">{donor.available ? t('donor.available') : t('donor.paused')}</span>
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-9 cursor-pointer appearance-none rounded-full bg-slate-300 transition-colors before:block before:h-4 before:w-4 before:translate-x-0.5 before:rounded-full before:bg-white before:transition-transform checked:bg-primary checked:before:translate-x-4.5 rtl:before:-translate-x-0.5 rtl:checked:before:-translate-x-4.5"
          checked={donor.available}
          disabled={busy}
          onChange={(e) => update({ available: e.target.checked })}
        />
      </label>
      <p className="mt-5 mb-2 text-sm font-medium text-slate-700">{t('donor.radius')}</p>
      <div className="grid grid-cols-3 gap-2">
        {RADII.map((r) => (
          <Button
            key={r}
            variant={donor.alertRadiusKm === r ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => update({ alertRadiusKm: r })}
          >
            <span dir="ltr">{r} km</span>
          </Button>
        ))}
      </div>
      {error && (
        <div className="mt-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
    </Card>
  );
}

function AlertsCard() {
  const { t } = useTranslation();
  const alerts = useAsync(() => api<DonorAlert[]>('/requests/alerts'));
  const [accepted, setAccepted] = useState<
    Record<string, { name: string; address: string; lat: number; lng: number }>
  >({});
  const [error, setError] = useState<string | null>(null);

  const respond = async (id: string, status: 'ACCEPTED' | 'DECLINED') => {
    setError(null);
    try {
      const res = await api<{ center: { name: string; address: string; lat: number; lng: number } | null }>(
        `/requests/${id}/responses`,
        {
          method: 'POST',
          body: { status }
        }
      );
      if (res.center) setAccepted({ ...accepted, [id]: res.center });
      await alerts.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card title={t('donor.alerts')} icon="notifications_active">
      {error && (
        <div className="mb-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      {alerts.error ? (
        <ErrorBox error={alerts.error} onRetry={alerts.reload} />
      ) : alerts.loading && !alerts.data ? (
        <Spinner />
      ) : alerts.data!.length === 0 ? (
        <Empty>{t('donor.noAlerts')}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {alerts.data!.map((a) => {
            const center =
              accepted[a.request.id] ??
              (a.myResponse === 'ACCEPTED'
                ? {
                    name: a.request.centerName,
                    address: a.request.centerAddress,
                    lat: a.request.centerLat,
                    lng: a.request.centerLng
                  }
                : null);
            return (
              <li key={a.request.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  {a.request.requiredTypes.map((b) => (
                    <BloodType key={b} type={b} />
                  ))}
                  <StatusBadge status={a.request.urgency} />
                  <span className="font-medium">{a.request.centerName}</span>
                  <span className="text-sm text-slate-500">· {formatKm(a.distanceKm)}</span>
                </div>
                <p className="text-sm text-slate-600">
                  {t('donor.needed', { count: a.request.unitsNeeded, date: formatDate(a.request.deadline) })}
                  {a.request.notes && ` — ${a.request.notes}`}
                </p>
                {center ? (
                  <Notice
                    tone="green"
                    action={
                      <a
                        className="font-medium underline"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://www.openstreetmap.org/directions?to=${center.lat}%2C${center.lng}`}
                      >
                        {t('donor.directions')}
                      </a>
                    }
                  >
                    {t('donor.youAccepted')} <strong>{center.name}</strong>, {center.address}
                  </Notice>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => respond(a.request.id, 'ACCEPTED')}>{t('donor.accept')}</Button>
                    <Button
                      variant={a.myResponse === 'DECLINED' ? 'secondary' : 'ghost'}
                      disabled={a.myResponse === 'DECLINED'}
                      onClick={() => respond(a.request.id, 'DECLINED')}
                    >
                      {t('donor.decline')}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function HistoryCard() {
  const { t } = useTranslation();
  const history = useAsync(() => api<Donation[]>('/donors/me/donations'));
  return (
    <Card title={t('donor.history')} icon="history">
      {history.error ? (
        <ErrorBox error={history.error} onRetry={history.reload} />
      ) : !history.data ? (
        <Spinner />
      ) : history.data.length === 0 ? (
        <Empty>{t('donor.noHistory')}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {history.data.map((d) => (
            <li key={d.id} className="flex items-center justify-between py-2.5">
              <span>{formatDate(d.date)}</span>
              <span className="flex items-center gap-3 text-slate-600">
                {d.volumeMl} ml <BloodType type={d.bloodType} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
