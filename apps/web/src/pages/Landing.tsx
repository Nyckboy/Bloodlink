import { ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { LanguageSwitch } from '../components/Layout';
import { Button, cx, Icon } from '../components/ui';

type Level = 'critical' | 'low' | 'healthy';

/** Illustrative figures for the hero card (labelled "Example" on screen). */
const EXAMPLE: Record<
  string,
  { units: number; threshold: number; level: Level; donors: number; km: number; on: number; need: number }
> = {
  'O-': { units: 7, threshold: 25, level: 'critical', donors: 142, km: 10, on: 4, need: 5 },
  'B-': { units: 11, threshold: 20, level: 'low', donors: 38, km: 20, on: 2, need: 3 },
  'A+': { units: 64, threshold: 40, level: 'healthy', donors: 0, km: 10, on: 0, need: 0 }
};

const LEVEL = {
  critical: {
    text: 'text-primary',
    badge: 'bg-primary-container text-on-primary-container',
    key: 'alertReady'
  },
  low: { text: 'text-warning', badge: 'bg-warning-container text-on-warning-container', key: 'targeted' },
  healthy: { text: 'text-success', badge: 'bg-success-container text-on-success-container', key: 'reserveOk' }
} as const;

function Logo() {
  return (
    <a href="#top" className="flex shrink-0 items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-on-primary">
        <Icon name="water_drop" filled className="text-[18px]" />
      </span>
      <span className="font-display text-lg font-bold tracking-tight text-on-surface">BloodLink</span>
    </a>
  );
}

function Kicker({ children, className }: { children: string; className?: string }) {
  return (
    <div
      className={cx('font-mono text-xs font-semibold tracking-wider uppercase', className ?? 'text-primary')}
    >
      {children}
    </div>
  );
}

function DispatchPreview() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const [type, setType] = useState('O-');
  const d = EXAMPLE[type]!;
  const lv = LEVEL[d.level];
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4 opacity-90">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-outline">
          <span className="font-semibold tracking-wider uppercase">{t('home.beforeLabel')}</span>
          <span className="font-mono font-semibold text-primary">{t('home.beforeBags')}</span>
        </div>
        <div className="rounded-lg border border-outline-variant bg-surface p-3 text-xs text-on-surface-variant italic">
          {t('home.beforeMsg')}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-outline">
          <span>{t('home.beforeReach')}</span>
          <span>·</span>
          <span>{t('home.beforeIncompat')}</span>
          <span>·</span>
          <span>{t('home.beforeNoVisibility')}</span>
        </div>
      </div>

      <div className="rounded-xl border-2 border-secondary bg-surface p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Kicker>{t('home.afterLabel')}</Kicker>
              <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-semibold text-outline">
                {t('home.exampleTag')}
              </span>
            </div>
            <div className="mt-0.5 text-sm font-bold text-on-surface">CRTS Rabat-Salé-Kénitra</div>
          </div>
          <div
            dir="ltr"
            className="flex items-center gap-1 rounded-lg border border-outline-variant bg-surface-container p-1"
            role="tablist"
          >
            {Object.keys(EXAMPLE).map((b) => (
              <button
                key={b}
                type="button"
                role="tab"
                aria-selected={b === type}
                onClick={() => setType(b)}
                className={cx(
                  'cursor-pointer rounded px-2.5 py-1 font-mono text-xs font-bold',
                  b === type ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                )}
              >
                {b.replace('-', '−')}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3.5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-xs text-outline">{t('home.stockLabel')}</span>
              <div className="text-lg font-extrabold tabular-nums text-on-surface">
                {t('home.bags', { units: d.units, threshold: d.threshold })}{' '}
                <span className={cx('ms-1 text-xs font-semibold', lv.text)}>({t(`home.${d.level}`)})</span>
              </div>
            </div>
            <span className={cx('rounded-full px-2.5 py-1 text-xs font-semibold', lv.badge)}>
              {t(`home.${lv.key}`)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-outline-variant bg-surface-container-low p-3">
              <div className="text-[11px] text-outline">{t('home.matches')}</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-on-surface">
                {t('home.donorsCount', { count: d.donors })}
              </div>
            </div>
            <div className="rounded-lg border border-outline-variant bg-surface-container-low p-3">
              <div className="text-[11px] text-outline">{t('home.radius')}</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-on-surface">
                {t('home.withinKm', { km: d.km })}
              </div>
            </div>
            <div className="rounded-lg border border-outline-variant bg-success-container p-3">
              <div className="text-[11px] text-on-success-container">{t('home.confirmed')}</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-on-success-container">
                {d.need > 0 ? `${d.on} / ${d.need}` : t('home.noDeficit')}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-outline-variant pt-3 text-xs text-on-surface-variant">
          <span>{t('home.zeroSpam')}</span>
          <button
            type="button"
            onClick={login}
            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-primary hover:underline"
          >
            {t('home.tryDemo')}
            <Icon name="arrow_forward" flip className="text-[16px]" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  const { t } = useTranslation();
  const { login, register } = useAuth();
  const cols = t('home.cols', { returnObjects: true }) as string[];
  const rows = t('home.rows', { returnObjects: true }) as string[][];
  const donorPoints = t('home.donorPoints', { returnObjects: true }) as string[];
  const centerPoints = t('home.centerPoints', { returnObjects: true }) as string[];
  const stats: [string, string, boolean][] = [
    [t('home.s1v'), t('home.s1'), false],
    [t('home.s2v'), t('home.s2'), true],
    [t('home.s3v'), t('home.s3'), false]
  ];

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      {/* Urgency strip */}
      <div className="bg-secondary px-4 py-2 text-center text-xs text-on-secondary">
        <span className="opacity-80">{t('home.strip')}</span>{' '}
        <strong className="font-semibold">{t('home.stripDays')}</strong>{' '}
        <span className="opacity-80">{t('home.stripWho')}</span>{' '}
        <strong className="font-semibold">{t('home.stripDaily')}</strong>
      </div>

      <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 lg:px-8">
          <Logo />
          <nav className="hidden items-center gap-8 text-sm font-medium text-on-surface-variant lg:flex">
            <a href="#problem" className="hover:text-on-surface">
              {t('home.navWhy')}
            </a>
            <a href="#portals" className="hover:text-on-surface">
              {t('home.navPortals')}
            </a>
            <a href="#privacy" className="hover:text-on-surface">
              {t('home.navPrivacy')}
            </a>
          </nav>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <LanguageSwitch />
            <span className="hidden sm:block">
              <Button variant="ghost" onClick={login}>
                {t('landing.login')}
              </Button>
            </span>
            <Button onClick={register} className="whitespace-nowrap">
              {t('landing.register')}
            </Button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="border-b border-outline-variant bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 py-12 lg:grid-cols-12 lg:px-8 lg:py-20">
            <div className="flex flex-col gap-5 lg:col-span-6">
              <Kicker>{t('home.kicker')}</Kicker>
              <h1 className="font-display text-4xl leading-[1.08] font-extrabold tracking-tight text-on-surface sm:text-5xl lg:text-[52px]">
                {t('home.heroTitle')}
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-on-surface-variant sm:text-lg">
                {t('home.heroText')}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button size="lg" onClick={register}>
                  {t('home.ctaDonor')}
                  <Icon name="arrow_forward" flip className="text-[18px]" />
                </Button>
                <Button size="lg" variant="secondary" onClick={login}>
                  {t('home.ctaCenter')}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-medium text-outline">
                {[
                  ['check_circle', t('home.trust1')],
                  ['lock', t('home.trust2')],
                  ['my_location', t('home.trust3')]
                ].map(([icon, label]) => (
                  <span key={icon} className="flex items-center gap-1.5">
                    <Icon name={icon!} className="text-[16px] text-success" />
                    {label}
                  </span>
                ))}
              </div>
            </div>
            <div className="lg:col-span-6">
              <DispatchPreview />
            </div>
          </div>
        </section>

        {/* The reality on the ground */}
        <section
          id="problem"
          className="scroll-mt-20 border-b border-outline-variant bg-surface-container-low"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-12 px-4 py-16 lg:grid-cols-12 lg:px-8">
            <div className="space-y-6 lg:col-span-5">
              <div>
                <Kicker>{t('home.problemKicker')}</Kicker>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-on-surface">
                  {t('home.problemTitle')}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-on-surface-variant">
                  {t('home.problemText')}
                </p>
              </div>
              <div className="divide-y divide-outline-variant border-y border-outline-variant">
                {stats.map(([value, label, red]) => (
                  <div key={value} className="flex items-baseline justify-between gap-4 py-4">
                    <span
                      className={cx(
                        'shrink-0 font-display text-2xl font-extrabold whitespace-nowrap tabular-nums',
                        red ? 'text-primary' : 'text-on-surface'
                      )}
                    >
                      {value}
                    </span>
                    <span className="text-end text-xs text-on-surface-variant">{label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface lg:col-span-7">
              <div className="border-b border-outline-variant px-5 py-4">
                <h3 className="text-sm font-bold text-on-surface">{t('home.tableTitle')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface-variant">
                    <tr>
                      {cols.map((c, i) => (
                        <th
                          key={c}
                          className={cx(
                            'px-5 py-3 text-start',
                            i === 3 && 'bg-primary-container/50 text-on-primary-container'
                          )}
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant text-xs">
                    {rows.map((r) => (
                      <tr key={r[0]}>
                        <td className="px-5 py-3.5 font-semibold text-on-surface">{r[0]}</td>
                        <td className="px-5 py-3.5 text-outline">{r[1]}</td>
                        <td className="px-5 py-3.5 text-outline">{r[2]}</td>
                        <td className="bg-primary-container/20 px-5 py-3.5 font-semibold text-on-surface">
                          {r[3]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* Two portals */}
        <section id="portals" className="scroll-mt-20 border-b border-outline-variant bg-surface">
          <div className="mx-auto max-w-7xl px-4 py-16 lg:px-8">
            <div className="mb-10 max-w-2xl">
              <Kicker>{t('home.portalsKicker')}</Kicker>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-on-surface">
                {t('home.portalsTitle')}
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Portal
                tag={t('home.donorTag')}
                badge={t('home.donorBadge')}
                badgeClass="bg-success-container text-on-success-container"
                title={t('home.donorTitle')}
                points={donorPoints}
                checkClass="text-primary"
                actions={
                  <>
                    <Button onClick={register}>{t('home.donorCreate')}</Button>
                    <Button variant="ghost" onClick={login}>
                      {t('home.signIn')}
                      <Icon name="arrow_forward" flip className="text-[16px]" />
                    </Button>
                  </>
                }
              />
              <Portal
                tag={t('home.centerTag')}
                badge={t('home.centerBadge')}
                badgeClass="border border-outline-variant bg-surface text-on-surface"
                title={t('home.centerTitle')}
                points={centerPoints}
                checkClass="text-secondary"
                actions={
                  <>
                    <Button variant="dark" onClick={login}>
                      {t('home.centerSpace')}
                    </Button>
                    <span className="text-xs text-outline">{t('home.centerNote')}</span>
                  </>
                }
              />
            </div>
          </div>
        </section>

        {/* Privacy and safety */}
        <section id="privacy" className="scroll-mt-20 border-b border-outline-variant bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-14 md:grid-cols-3 lg:px-8">
            {(
              [
                ['p1', 'text-success'],
                ['p2', 'text-on-surface'],
                ['p3', 'text-primary']
              ] as const
            ).map(([k, color]) => (
              <div key={k}>
                <Kicker className={color}>{t(`home.${k}k`)}</Kicker>
                <h3 className="mt-1.5 text-base font-bold text-on-surface">{t(`home.${k}t`)}</h3>
                <p className="mt-1.5 text-sm text-on-surface-variant">{t(`home.${k}d`)}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Closing */}
        <section className="bg-secondary text-on-secondary">
          <div className="mx-auto flex max-w-7xl flex-col justify-between gap-8 px-4 py-14 lg:flex-row lg:items-center lg:px-8">
            <div className="max-w-xl">
              <h2 className="font-display text-3xl font-extrabold tracking-tight">
                {t('home.closingTitle')}
              </h2>
              <p className="mt-2 text-sm text-slate-300">{t('home.closingText')}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Button size="lg" onClick={register}>
                {t('landing.register')}
              </Button>
              <Button
                size="lg"
                onClick={login}
                className="border border-white/20 bg-white/10 text-white hover:bg-white/20"
                variant="ghost"
              >
                {t('landing.login')}
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-outline-variant bg-surface py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-xs text-outline sm:flex-row lg:px-8">
          <div>
            <strong className="text-on-surface">BloodLink</strong> · {t('footer.tagline')}
          </div>
          <div>{t('footer.privacy')}</div>
        </div>
      </footer>
    </div>
  );
}

function Portal({
  tag,
  badge,
  badgeClass,
  title,
  points,
  checkClass,
  actions
}: {
  tag: string;
  badge: string;
  badgeClass: string;
  title: string;
  points: string[];
  checkClass: string;
  actions: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-6 rounded-xl border border-outline-variant bg-surface-container-low p-7">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Kicker className="text-on-surface-variant">{tag}</Kicker>
          <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', badgeClass)}>{badge}</span>
        </div>
        <h3 className="font-display text-xl font-bold text-on-surface">{title}</h3>
        <ul className="mt-4 space-y-2.5 text-sm text-on-surface-variant">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-2.5">
              <Icon name="check" className={cx('mt-0.5 text-[18px]', checkClass)} />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-3 pt-2">{actions}</div>
    </div>
  );
}
