import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, ApiError, Donation, Donor, DonorAlert } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { formatDate, formatDateTime, formatKm } from '../../lib/format';
import {
  Badge,
  BloodType,
  Button,
  Card,
  cx,
  Empty,
  ErrorBox,
  Icon,
  Notice,
  PageTitle,
  Spinner,
  StatCard,
  StatusBadge
} from '../../components/ui';
import { LegalStrip, NeedBloodBanner } from '../../components/NeedBloodBanner';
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

  return <DonorDashboard donor={me.data!} onChange={(d) => me.setData(d)} />;
}

function DonorDashboard({ donor, onChange }: { donor: Donor; onChange: (d: Donor) => void }) {
  const { t } = useTranslation();
  const history = useAsync(() => api<Donation[]>('/donors/me/donations'));
  return (
    <div className="space-y-6">
      <PageTitle
        title={t('donor.welcome', { name: donor.firstName })}
        actions={
          <Link to="/donor/profile">
            <Button variant="secondary">
              <Icon name="manage_accounts" className="text-[18px]" />
              {t('donor.editProfile')}
            </Button>
          </Link>
        }
      />
      <StatusCard donor={donor} onChange={onChange} />
      <LegalStrip />

      <div className="grid gap-6 lg:grid-cols-3">
        <SoonCard screen="precheck" icon="fact_check" to="/donor/precheck" />
        <SoonCard screen="appointments" icon="event" to="/donor/appointments" className="lg:col-span-2" />
      </div>

      <AlertsSection />

      <ImpactCard donor={donor} donations={history.data} />

      <HistoryCard history={history} />

      <NeedBloodBanner />
    </div>
  );
}

/** Eligibility on the left, availability and alert radius on the right (one card, as in the first version). */
function StatusCard({ donor, onChange }: { donor: Donor; onChange: (d: Donor) => void }) {
  const { t } = useTranslation();
  const e = donor.eligibility;
  const waiting = !e.eligible && e.reasons.length === 1 && e.reasons[0] === 'RECOVERY_PERIOD';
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

  const tone = e.eligible ? 'green' : waiting ? 'amber' : 'red';
  const ring = {
    green: 'bg-success-container text-success',
    amber: 'bg-warning-container text-warning',
    red: 'bg-primary-container text-primary'
  }[tone];

  return (
    <section className="rounded-xl border border-outline-variant bg-surface p-5">
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4">
          <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-full', ring)}>
            <Icon
              name={e.eligible ? 'check_circle' : waiting ? 'hourglass_top' : 'block'}
              className="text-[26px]"
            />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="font-display text-lg font-bold text-on-surface">
                {e.eligible
                  ? t('donor.eligibleTitle')
                  : waiting
                    ? t('donor.waitTitle', { count: e.daysRemaining })
                    : t('donor.notEligibleTitle')}
              </h2>
              <span className="font-mono text-xs text-outline">
                {donor.lastDonationDate
                  ? t('ui.donor.lastDonation', { date: formatDate(donor.lastDonationDate) })
                  : t('ui.donor.noDonation')}
              </span>
            </div>
            {e.eligible && donor.bloodType && (
              <p className="mt-1 text-sm text-on-surface-variant">
                {t('ui.donor.alertsFor', { type: donor.bloodType, km: donor.alertRadiusKm })}{' '}
                {t('ui.donor.rule', { interval: e.intervalDays, max: e.maxDonationsPerYear })}
              </p>
            )}
            {waiting && (
              <p className="mt-1 text-sm text-on-surface-variant">
                {t('donor.waitText', { date: formatDate(e.nextEligibleDate) })}{' '}
                {t('ui.donor.rule', { interval: e.intervalDays, max: e.maxDonationsPerYear })}
              </p>
            )}
            {!e.eligible && !waiting && (
              <ul className="mt-1 list-inside list-disc text-sm text-on-surface-variant">
                {e.reasons.map((r) => (
                  <li key={r}>{t(`donor.reasons.${r}`, { max: e.maxDonationsPerYear })}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 lg:items-end">
          <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-on-surface">
            {donor.available ? t('ui.donor.availableFor') : t('donor.paused')}
            <input
              type="checkbox"
              role="switch"
              className="h-5 w-9 cursor-pointer appearance-none rounded-full bg-slate-300 transition-colors before:block before:h-4 before:w-4 before:translate-x-0.5 before:rounded-full before:bg-white before:transition-transform checked:bg-success checked:before:translate-x-4.5 rtl:before:-translate-x-0.5 rtl:checked:before:-translate-x-4.5"
              checked={donor.available}
              disabled={busy}
              onChange={(ev) => update({ available: ev.target.checked })}
            />
          </label>
          <div
            className="flex gap-1 rounded-lg border border-outline-variant bg-surface-container p-1"
            role="radiogroup"
            aria-label={t('donor.radius')}
          >
            {RADII.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={donor.alertRadiusKm === r}
                disabled={busy}
                onClick={() => update({ alertRadiusKm: r })}
                className={cx(
                  'cursor-pointer rounded-md px-3 py-1 font-mono text-xs font-semibold',
                  donor.alertRadiusKm === r
                    ? 'bg-surface text-on-surface shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                )}
              >
                <span dir="ltr">{r} km</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {error && (
        <div className="mt-4">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
    </section>
  );
}

/** Card of a feature that has no service yet: says what it will do and links to its placeholder. */
function SoonCard({
  screen,
  icon,
  to,
  className
}: {
  screen: 'precheck' | 'appointments';
  icon: string;
  to: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <section
      className={cx(
        'flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface p-5',
        className
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-on-surface">
            <Icon name={icon} className="text-[20px] text-primary" />
            {t(`soon.${screen}.title`)}
          </h2>
          <Badge tone="amber">{t('soon.short')}</Badge>
        </div>
        <p className="mt-1 text-xs text-on-surface-variant">{t(`soon.${screen}.text`)}</p>
      </div>
      <Link to={to}>
        <Button variant="secondary" className="w-full">
          {t('ui.donor.open')}
        </Button>
      </Link>
    </section>
  );
}

function AlertsSection() {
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
        { method: 'POST', body: { status } }
      );
      if (res.center) setAccepted({ ...accepted, [id]: res.center });
      await alerts.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-on-surface">
          <Icon name="notifications_active" className="text-[22px] text-primary" />
          {t('donor.alerts')}
        </h2>
        <p className="text-xs text-on-surface-variant">{t('ui.donor.alertsSubtitle')}</p>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      {alerts.error ? (
        <ErrorBox error={alerts.error} onRetry={alerts.reload} />
      ) : alerts.loading && !alerts.data ? (
        <Spinner />
      ) : alerts.data!.length === 0 ? (
        <div className="rounded-xl border border-outline-variant bg-surface">
          <Empty>{t('donor.noAlerts')}</Empty>
        </div>
      ) : (
        alerts.data!.map((a) => {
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
            <article
              key={a.request.id}
              className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface p-5 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex items-start gap-4">
                <div className="flex flex-col gap-1">
                  {a.request.requiredTypes.map((b) => (
                    <BloodType key={b} type={b} size="lg" />
                  ))}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-on-surface">{a.request.centerName}</span>
                    <StatusBadge status={a.request.urgency} />
                  </div>
                  <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-on-surface-variant">
                    <span className="font-mono">{formatKm(a.distanceKm)}</span>
                    <span>· {t('ui.donor.deadline', { date: formatDateTime(a.request.deadline) })}</span>
                    <span>· {t('common.unitsShort', { count: a.request.unitsNeeded })}</span>
                    <span>· {t('ui.donor.privacy')}</span>
                  </p>
                  {a.request.notes && (
                    <p className="mt-1 text-sm text-on-surface-variant">{a.request.notes}</p>
                  )}
                </div>
              </div>
              {center ? (
                <Notice
                  tone="green"
                  action={
                    <a
                      className="font-semibold underline"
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
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={a.myResponse === 'DECLINED'}
                    onClick={() => respond(a.request.id, 'DECLINED')}
                  >
                    {t('donor.decline')}
                  </Button>
                  <Button onClick={() => respond(a.request.id, 'ACCEPTED')}>
                    <Icon name="directions" className="text-[18px]" />
                    {t('donor.accept')}
                  </Button>
                </div>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}

function ImpactCard({ donor, donations }: { donor: Donor; donations: Donation[] | undefined }) {
  const { t } = useTranslation();
  const list = donations ?? [];
  const litres = list.reduce((s, d) => s + d.volumeMl, 0) / 1000;
  const e = donor.eligibility;
  return (
    <Card
      title={t('ui.donor.impactTitle')}
      subtitle={t('ui.donor.impactText')}
      icon="favorite"
      actions={
        <Link to="/donor/impact">
          <Button variant="secondary" size="sm">
            <Icon name="military_tech" className="text-[16px]" />
            {t('ui.donor.badgesLink')}
          </Button>
        </Link>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t('ui.donor.statDonations')} value={list.length} icon="water_drop" tone="red" />
        <StatCard
          label={t('ui.donor.statLitres')}
          value={`${litres.toLocaleString(undefined, { maximumFractionDigits: 2 })} L`}
          icon="science"
          tone="red"
        />
        <StatCard label={t('ui.donor.statLives')} value={list.length * 3} icon="favorite" tone="red" />
        <StatCard
          label={t('ui.donor.statNext')}
          value={e.eligible ? t('ui.donor.now') : formatDate(e.nextEligibleDate)}
          icon="event_available"
          tone={e.eligible ? 'green' : 'amber'}
        />
      </div>
    </Card>
  );
}

function HistoryCard({
  history
}: {
  history: { data?: Donation[]; error?: Error | null; reload: () => void };
}) {
  const { t } = useTranslation();
  return (
    <Card
      title={t('donor.history')}
      icon="history"
      actions={
        history.data && (
          <span className="text-xs font-semibold text-outline">
            {t('ui.donor.historySubtitle', { count: history.data.length })}
          </span>
        )
      }
    >
      {history.error ? (
        <ErrorBox error={history.error} onRetry={history.reload} />
      ) : !history.data ? (
        <Spinner />
      ) : history.data.length === 0 ? (
        <Empty>{t('donor.noHistory')}</Empty>
      ) : (
        <ul className="divide-y divide-outline-variant">
          {history.data.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <BloodType type={d.bloodType} />
                <span className="font-mono text-xs text-on-surface-variant">
                  {formatDate(d.date)} · {d.volumeMl} ml
                </span>
              </div>
              <Badge tone="green">
                <Icon name="verified" className="text-[14px]" />
                {t('ui.donor.verified')}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
