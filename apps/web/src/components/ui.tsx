import {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from 'react';
import { useTranslation } from 'react-i18next';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-red-300',
  secondary: 'bg-white text-stone-800 border border-stone-300 hover:bg-stone-100 disabled:text-stone-400',
  ghost: 'text-stone-700 hover:bg-stone-100 disabled:text-stone-400',
  danger: 'bg-white text-red-700 border border-red-300 hover:bg-red-50 disabled:text-red-300'
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700',
        size === 'sm' ? 'px-2.5 py-1.5 text-sm' : 'px-4 py-2',
        variants[variant],
        className
      )}
      {...props}
    />
  );
}

export function Card({
  title,
  actions,
  children,
  className
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('rounded-xl border border-stone-200 bg-white p-5 shadow-sm', className)}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
  className
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('flex flex-col gap-1.5 text-sm', className)}>
      <span className="font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

const inputClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-900 placeholder:text-stone-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-100';

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...p} className={cx(inputClass, p.className)} />
);
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cx(inputClass, p.className)} />
);
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(inputClass, p.className)} />
);

const tones = {
  red: 'bg-red-100 text-red-800 ring-red-200',
  amber: 'bg-amber-100 text-amber-800 ring-amber-200',
  green: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  gray: 'bg-stone-100 text-stone-700 ring-stone-200',
  blue: 'bg-sky-100 text-sky-800 ring-sky-200'
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        tones[tone]
      )}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  CRITICAL: 'red',
  LOW: 'amber',
  HEALTHY: 'green',
  HIGH: 'amber',
  NORMAL: 'gray',
  OPEN: 'blue',
  FULFILLED: 'green',
  EXPIRED: 'gray',
  CANCELLED: 'gray',
  ACCEPTED: 'blue',
  DECLINED: 'gray',
  ARRIVED: 'amber',
  DONATED: 'green',
  NOT_ELIGIBLE: 'red',
  PENDING: 'amber',
  VERIFIED: 'green',
  REJECTED: 'red',
  SUSPENDED: 'amber',
  REMOVED: 'gray',
  SHORTAGE_SOON: 'red',
  WATCH: 'amber',
  OK: 'green',
  STABLE: 'gray'
};

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONE[status] ?? 'gray'}>{t(`status.${status}`)}</Badge>;
}

export function BloodType({ type, size = 'md' }: { type: string; size?: 'md' | 'lg' }) {
  return (
    <span
      dir="ltr"
      className={cx(
        'inline-flex items-center justify-center rounded-lg bg-red-700 font-bold text-white',
        size === 'lg' ? 'h-12 min-w-12 px-2 text-lg' : 'h-7 min-w-9 px-1.5 text-sm'
      )}
    >
      {type}
    </span>
  );
}

export function Spinner() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 py-8 text-stone-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-red-700" />
      {t('common.loading')}
    </div>
  );
}

export function Notice({
  tone = 'gray',
  children,
  action
}: {
  tone?: Tone;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cx(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm ring-1 ring-inset',
        tones[tone]
      )}
      role={tone === 'red' ? 'alert' : 'status'}
    >
      <div>{children}</div>
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="red"
      action={
        onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        )
      }
    >
      <strong>{t('common.error')}</strong> — {error.message}
    </Notice>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return <p className="py-6 text-center text-sm text-stone-500">{children ?? t('common.none')}</p>;
}

export function PageTitle({
  title,
  subtitle,
  actions
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-stone-600">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
