import { FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, BLOOD_TYPES, BloodType, Urgency } from '../../lib/api';
import { Button, Field, Input, Notice, Select, Textarea } from '../../components/ui';

export interface Prefill {
  requiredTypes: BloodType[];
  unitsNeeded: number;
  urgency: Urgency;
  suggestionId?: string;
}

/** datetime-local value for "now + hours" in the browser's time zone. */
function localInput(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function NewRequestForm({
  prefill,
  onDone,
  onCancel
}: {
  prefill?: Prefill;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [types, setTypes] = useState<BloodType[]>(prefill?.requiredTypes ?? []);
  const [units, setUnits] = useState(String(prefill?.unitsNeeded ?? 2));
  const [urgency, setUrgency] = useState<Urgency>(prefill?.urgency ?? 'HIGH');
  const [deadline, setDeadline] = useState(localInput(8));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (b: BloodType) => setTypes(types.includes(b) ? types.filter((x) => x !== b) : [...types, b]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (types.length === 0) return setError(t('request.types'));
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ notifiedCount: number; matchingAvailable: boolean }>('/requests', {
        method: 'POST',
        body: {
          requiredTypes: types,
          unitsNeeded: Number(units),
          urgency,
          deadline: new Date(deadline).toISOString(),
          notes: notes.trim() || null,
          ...(prefill?.suggestionId && { suggestionId: prefill.suggestionId })
        }
      });
      onDone(
        res.matchingAvailable
          ? `${t('request.published')} ${t('center.notified', { count: res.notifiedCount })}`
          : t('request.matchingOff')
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label={t('request.types')}>
        <div className="flex flex-wrap gap-2" dir="ltr">
          {BLOOD_TYPES.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => toggle(b)}
              aria-pressed={types.includes(b)}
              className={`h-9 min-w-12 rounded-lg border px-2 font-bold ${types.includes(b) ? 'border-primary bg-primary text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {b}
            </button>
          ))}
        </div>
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('request.unitsNeeded')}>
          <Input
            type="number"
            min={1}
            max={50}
            required
            value={units}
            onChange={(e) => setUnits(e.target.value)}
          />
        </Field>
        <Field label={t('request.urgency')}>
          <Select value={urgency} onChange={(e) => setUrgency(e.target.value as Urgency)}>
            {(['CRITICAL', 'HIGH', 'NORMAL'] as const).map((u) => (
              <option key={u} value={u}>
                {t(`status.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('request.deadline')}>
          <Input
            type="datetime-local"
            required
            min={localInput(0)}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </Field>
      </div>
      <Field label={t('request.notes')} hint={t('common.optional')}>
        <Textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {t('request.publish')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
