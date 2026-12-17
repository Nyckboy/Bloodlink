import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Icon } from './ui';

/** "Need blood for yourself or a relative?" call to action, shown on every dashboard. */
export function NeedBloodBanner() {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface p-5 md:flex-row md:items-center">
      <div className="flex items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-container text-primary">
          <Icon name="volunteer_activism" className="text-[22px]" />
        </span>
        <div>
          <h2 className="font-display text-base font-bold text-on-surface">{t('ui.needBlood.title')}</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-on-surface-variant">{t('ui.needBlood.text')}</p>
        </div>
      </div>
      <Link to="/community?tab=new" className="shrink-0">
        <Button size="lg">
          <Icon name="add" className="text-[18px]" />
          {t('ui.needBlood.button')}
        </Button>
      </Link>
    </section>
  );
}

/** Law 03-94 reminder strip. */
export function LegalStrip() {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-outline-variant bg-surface px-4 py-3 text-xs text-on-surface-variant">
      <Icon name="gavel" className="mt-px text-[16px] text-primary" />
      <span>{t('ui.legal')}</span>
    </div>
  );
}
