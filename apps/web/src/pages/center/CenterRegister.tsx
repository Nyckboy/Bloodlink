import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, Center } from '../../lib/api';
import { Button, Card, Field, Input, Notice, PageTitle } from '../../components/ui';
import { MapPicker, Point } from '../../components/MapPicker';

export function CenterRegister({ onCreated }: { onCreated: (c: Center) => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState({ name: '', city: '', address: '', phone: '', openingHours: '' });
  const [point, setPoint] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!point) return setError(t('profile.mapHint'));
    setBusy(true);
    setError(null);
    try {
      onCreated(
        await api<Center>('/centers', {
          method: 'POST',
          body: {
            ...v,
            phone: v.phone.trim() || null,
            openingHours: v.openingHours.trim() || null,
            lat: point.lat,
            lng: point.lng
          }
        })
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle title={t('center.registerTitle')} subtitle={t('center.registerText')} />
      <Card>
        <form onSubmit={submit} className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('center.name')} className="sm:col-span-2">
              <Input required minLength={3} value={v.name} onChange={set('name')} />
            </Field>
            <Field label={t('center.city')}>
              <Input required value={v.city} onChange={set('city')} />
            </Field>
            <Field label={t('center.address')}>
              <Input required value={v.address} onChange={set('address')} />
            </Field>
            <Field label={t('center.phone')}>
              <Input type="tel" dir="ltr" value={v.phone} onChange={set('phone')} />
            </Field>
            <Field label={t('center.openingHours')}>
              <Input value={v.openingHours} onChange={set('openingHours')} placeholder="Lun–Sam 8h–18h" />
            </Field>
          </div>
          <Field label={t('center.location')}>
            <MapPicker value={point} onChange={setPoint} />
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <div>
            <Button type="submit" disabled={busy}>
              {t('center.submit')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
