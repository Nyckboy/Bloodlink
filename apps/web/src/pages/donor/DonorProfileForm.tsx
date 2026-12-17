import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BLOOD_TYPES, BloodType, Donor } from '../../lib/api';
import { Button, Field, Input, Notice, Select } from '../../components/ui';
import { MapPicker, Point } from '../../components/MapPicker';

export interface ProfileValues {
  firstName: string;
  lastName: string;
  phone: string | null;
  bloodType: BloodType | null;
  birthDate: string | null;
  sex: 'M' | 'F' | null;
  weightKg: number | null;
  city: string | null;
  address: string | null;
  location: Point | null;
  lastDonationDate: string | null;
}

const orNull = (s: string) => (s.trim() === '' ? null : s.trim());

/** Used both for the first profile (with consent) and for editing it. */
export function DonorProfileForm({
  initial,
  mode,
  onSubmit
}: {
  initial: Partial<Donor> & { firstName: string; lastName: string };
  mode: 'create' | 'edit';
  onSubmit: (values: ProfileValues) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [v, setV] = useState({
    firstName: initial.firstName,
    lastName: initial.lastName,
    phone: initial.phone ?? '',
    bloodType: initial.bloodType ?? '',
    birthDate: initial.birthDate ?? '',
    sex: initial.sex ?? '',
    weightKg: initial.weightKg?.toString() ?? '',
    city: initial.city ?? '',
    address: initial.address ?? '',
    lastDonationDate: initial.lastDonationDate ?? ''
  });
  const [location, setLocation] = useState<Point | null>(initial.location ?? null);
  const [consent, setConsent] = useState(mode === 'edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await onSubmit({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        phone: orNull(v.phone),
        bloodType: (orNull(v.bloodType) as BloodType) ?? null,
        birthDate: orNull(v.birthDate),
        sex: (orNull(v.sex) as 'M' | 'F') ?? null,
        weightKg: v.weightKg ? Number(v.weightKg) : null,
        city: orNull(v.city),
        address: orNull(v.address),
        location,
        lastDonationDate: orNull(v.lastDonationDate)
      });
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  return (
    <form onSubmit={submit} className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('profile.firstName')}>
          <Input required value={v.firstName} onChange={set('firstName')} maxLength={80} />
        </Field>
        <Field label={t('profile.lastName')}>
          <Input required value={v.lastName} onChange={set('lastName')} maxLength={80} />
        </Field>
        <Field label={t('profile.bloodType')}>
          <Select value={v.bloodType} onChange={set('bloodType')}>
            <option value="">{t('profile.unknownType')}</option>
            {BLOOD_TYPES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('profile.phone')}>
          <Input
            type="tel"
            dir="ltr"
            value={v.phone}
            onChange={set('phone')}
            placeholder="+212 6 00 00 00 00"
          />
        </Field>
        <Field label={t('profile.birthDate')}>
          <Input type="date" value={v.birthDate} onChange={set('birthDate')} max={today} />
        </Field>
        <Field label={t('profile.sex')}>
          <Select value={v.sex} onChange={set('sex')}>
            <option value="">—</option>
            <option value="M">{t('profile.male')}</option>
            <option value="F">{t('profile.female')}</option>
          </Select>
        </Field>
        <Field label={t('profile.weight')}>
          <Input type="number" min={20} max={300} step="0.1" value={v.weightKg} onChange={set('weightKg')} />
        </Field>
        <Field label={t('profile.lastDonation')} hint={t('common.optional')}>
          <Input type="date" value={v.lastDonationDate} onChange={set('lastDonationDate')} max={today} />
        </Field>
        <Field label={t('profile.city')}>
          <Input value={v.city} onChange={set('city')} maxLength={80} />
        </Field>
        <Field label={t('profile.address')}>
          <Input value={v.address} onChange={set('address')} maxLength={200} />
        </Field>
      </div>
      <Field label={t('profile.location')}>
        <MapPicker value={location} onChange={setLocation} />
      </Field>
      {mode === 'create' && (
        <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <input
            type="checkbox"
            required
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 h-4 w-4 accent-primary"
          />
          <span>{t('profile.consent')}</span>
        </label>
      )}
      {error && <Notice tone="red">{error}</Notice>}
      {saved && mode === 'edit' && <Notice tone="green">{t('common.saved')}</Notice>}
      <div>
        <Button type="submit" disabled={busy || !consent}>
          {mode === 'create' ? t('profile.submit') : t('common.save')}
        </Button>
      </div>
    </form>
  );
}
