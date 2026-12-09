import i18n from '../i18n';

const locale = () => (i18n.language === 'ar' ? 'ar-MA' : 'fr-MA');

export const formatDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(locale(), {
        dateStyle: 'medium'
      })
    : '—';

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

export const formatKm = (km: number | null | undefined) =>
  km == null ? '—' : `${km.toLocaleString(locale(), { maximumFractionDigits: 1 })} km`;
