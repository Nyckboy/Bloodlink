import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, BLOOD_TYPES, BloodType, PublicCenter, Relation, Urgency } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { Button, Card, Field, Input, Notice, Select, Spinner, Textarea } from '../../components/ui';

function localInput(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function NewCommunityForm({
  onDone,
  onCancel
}: {
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const centers = useAsync(() => api<PublicCenter[]>('/centers/directory'));
  const [form, setForm] = useState({
    patientName: '',
    relation: 'FAMILY' as Relation,
    bloodType: '' as BloodType | '',
    unitsNeeded: '1',
    urgency: 'HIGH' as Urgency,
    hospitalName: '',
    centerId: '',
    contactPhone: '',
    deadline: localInput(24),
    notes: ''
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ notifiedCount: number }>('/community', {
        method: 'POST',
        body: {
          ...form,
          unitsNeeded: Number(form.unitsNeeded),
          deadline: new Date(form.deadline).toISOString(),
          notes: form.notes.trim() || null
        }
      });
      onDone(t('community.form.published', { count: res.notifiedCount }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (centers.loading && !centers.data) return <Spinner />;

  return (
    <Card title={t('community.tabs.new')} icon="add_circle">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={t('community.form.patientName')}>
          <Input
            required
            minLength={2}
            maxLength={100}
            value={form.patientName}
            onChange={set('patientName')}
          />
        </Field>
        <Field label={t('community.form.relation')}>
          <Select value={form.relation} onChange={set('relation')}>
            {(['SELF', 'FAMILY', 'FRIEND', 'OTHER'] as Relation[]).map((r) => (
              <option key={r} value={r}>
                {t(`community.relations.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('community.form.bloodType')}>
          <Select required value={form.bloodType} onChange={set('bloodType')}>
            <option value="" disabled>
              —
            </option>
            {BLOOD_TYPES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('community.form.units')}>
          <Input
            type="number"
            min={1}
            max={10}
            required
            value={form.unitsNeeded}
            onChange={set('unitsNeeded')}
          />
        </Field>
        <Field label={t('request.urgency')}>
          <Select value={form.urgency} onChange={set('urgency')}>
            {(['CRITICAL', 'HIGH', 'NORMAL'] as Urgency[]).map((u) => (
              <option key={u} value={u}>
                {t(`status.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('request.deadline')}>
          <Input type="datetime-local" required value={form.deadline} onChange={set('deadline')} />
        </Field>
        <Field label={t('community.form.hospital')}>
          <Input
            required
            minLength={2}
            maxLength={150}
            value={form.hospitalName}
            onChange={set('hospitalName')}
          />
        </Field>
        <Field label={t('community.form.center')} hint={t('community.form.centerHint')}>
          <Select required value={form.centerId} onChange={set('centerId')}>
            <option value="" disabled>
              —
            </option>
            {(centers.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.city})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('community.form.phone')} hint={t('community.form.phoneHint')}>
          <Input
            type="tel"
            required
            pattern="[+0-9 ()-]{8,20}"
            placeholder="+212 6 …"
            value={form.contactPhone}
            onChange={set('contactPhone')}
          />
        </Field>
        <Field label={t('request.notes')} hint={t('common.optional')} className="sm:col-span-2">
          <Textarea rows={2} maxLength={300} value={form.notes} onChange={set('notes')} />
        </Field>
        <div className="sm:col-span-2">
          <Notice tone="amber">
            {t('community.legal')} {t('community.form.maxOpen')}
          </Notice>
        </div>
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={busy || !user}>
            {t('community.form.publish')}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
