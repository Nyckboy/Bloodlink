import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Icon } from '../components/ui';

export type SoonScreen = 'appointments' | 'precheck' | 'impact' | 'checkin' | 'centerAppointments' | 'audit';

const ICONS: Record<SoonScreen, string> = {
  appointments: 'event',
  precheck: 'fact_check',
  impact: 'military_tech',
  checkin: 'qr_code_scanner',
  centerAppointments: 'event_available',
  audit: 'history'
};

/**
 * Placeholder for a screen of the first web version that has no service behind it yet.
 * It says what the screen will do, so the menu already shows the whole product.
 */
export function ComingSoon({ screen }: { screen: SoonScreen }) {
  const { t } = useTranslation();
  const points = t(`soon.${screen}.points`, { returnObjects: true }) as string[];
  return (
    <div className="mx-auto max-w-2xl py-6">
      <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface">
        <div className="flex flex-col items-center gap-4 border-b border-outline-variant bg-surface-container-low px-6 py-10 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-container text-primary">
            <Icon name={ICONS[screen]} className="text-[34px]" />
          </span>
          <Badge tone="amber">
            <Icon name="construction" className="text-[14px]" />
            {t('soon.badge')}
          </Badge>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-on-surface">
            {t(`soon.${screen}.title`)}
          </h1>
          <p className="max-w-md text-sm text-on-surface-variant">{t(`soon.${screen}.text`)}</p>
        </div>
        <div className="px-6 py-6">
          <p className="font-mono text-xs font-semibold tracking-wider text-primary uppercase">
            {t('soon.planned')}
          </p>
          <ul className="mt-3 space-y-2.5 text-sm text-on-surface-variant">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-2.5">
                <Icon name="check" className="mt-0.5 text-[18px] text-primary" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs text-outline">{t('soon.intro')}</p>
          <Link to="/" className="mt-5 inline-block">
            <Button variant="secondary">
              <Icon name="arrow_back" flip className="text-[18px]" />
              {t('soon.back')}
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
