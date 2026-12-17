import {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from 'react';
import { useTranslation } from 'react-i18next';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Material Symbols icon (font loaded in index.html). `flip` mirrors arrows in Arabic. */
export function Icon({
  name,
  className,
  filled,
  flip
}: {
  name: string;
  className?: string;
  filled?: boolean;
  flip?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx('material-symbols-outlined', filled && 'filled', flip && 'flip-rtl', className)}
    >
      {name}
    </span>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-dark disabled:bg-red-300',
  secondary:
    'bg-surface text-on-surface border border-outline-variant hover:bg-surface-container-low disabled:text-slate-400',
  ghost: 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:text-slate-400',
  danger: 'bg-surface text-primary border border-red-300 hover:bg-red-50 disabled:text-red-300',
  dark: 'bg-secondary text-on-secondary hover:opacity-90 disabled:opacity-50'
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      className={cx(
        'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-6 py-3 text-sm' : 'px-4 py-2 text-sm',
        variants[variant],
        className
      )}
      {...props}
    />
  );
}

export function Card({
  title,
  subtitle,
  icon,
  actions,
  children,
  className,
  flush
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Body without padding (tables, lists with their own rows), header separated by a line. */
  flush?: boolean;
}) {
  const header = (title || actions) && (
    <header
      className={cx(
        'flex flex-wrap items-start justify-between gap-3',
        flush ? 'border-b border-outline-variant px-5 py-4' : 'mb-4'
      )}
    >
      <div className="min-w-0">
        {title && (
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-on-surface">
            {icon && <Icon name={icon} className="text-[20px] text-primary" />}
            {title}
          </h2>
        )}
        {subtitle && <p className="mt-0.5 text-xs text-on-surface-variant">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
  return (
    <section
      className={cx(
        'rounded-xl border border-outline-variant bg-surface',
        flush ? 'overflow-hidden' : 'p-5',
        className
      )}
    >
      {header}
      {children}
    </section>
  );
}

/** Progress bar (value and max in the same unit). */
export function Progress({ value, max, tone = 'red' }: { value: number; max: number; tone?: Tone }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const color = {
    red: 'bg-primary',
    amber: 'bg-warning',
    green: 'bg-success',
    gray: 'bg-outline',
    blue: 'bg-sky-500'
  }[tone];
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-surface-container" dir="ltr">
      <div className={cx('h-full rounded-full', color)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Small key figure, as on the first version's dashboards. */
export function StatCard({
  label,
  value,
  icon,
  tone = 'gray',
  hint
}: {
  label: ReactNode;
  value: ReactNode;
  icon?: string;
  tone?: Tone;
  hint?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-outline-variant bg-surface p-4">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-outline">
        <span>{label}</span>
        {icon && (
          <span className={cx('flex h-8 w-8 items-center justify-center rounded-lg', iconTones[tone])}>
            <Icon name={icon} className="text-[18px]" />
          </span>
        )}
      </div>
      <div className="mt-1 font-display text-2xl font-extrabold tabular-nums text-on-surface">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-outline">{hint}</div>}
    </div>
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
      <span className="font-semibold text-on-surface">{label}</span>
      {children}
      {hint && <span className="text-xs text-outline">{hint}</span>}
    </label>
  );
}

const inputClass =
  'w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-on-surface placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container';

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
  red: 'bg-primary-container text-on-primary-container ring-red-200',
  amber: 'bg-warning-container text-on-warning-container ring-amber-200',
  green: 'bg-success-container text-on-success-container ring-emerald-200',
  gray: 'bg-surface-container text-on-surface-variant ring-outline-variant',
  blue: 'bg-sky-50 text-sky-800 ring-sky-200'
};
const iconTones = {
  red: 'bg-primary-container text-primary',
  amber: 'bg-warning-container text-warning',
  green: 'bg-success-container text-success',
  gray: 'bg-surface-container text-on-surface-variant',
  blue: 'bg-sky-50 text-sky-700'
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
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
        'inline-flex items-center justify-center rounded-lg bg-primary font-mono font-bold text-on-primary',
        size === 'lg' ? 'h-12 min-w-12 px-2 text-lg' : 'h-7 min-w-9 px-1.5 text-xs'
      )}
    >
      {type}
    </span>
  );
}

export function Spinner() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 py-8 text-sm text-outline" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-outline-variant border-t-primary" />
      {t('common.loading')}
    </div>
  );
}

const noticeIcon: Record<Tone, string> = {
  red: 'error',
  amber: 'warning',
  green: 'check_circle',
  gray: 'info',
  blue: 'info'
};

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
      <div className="flex items-start gap-2.5">
        <Icon name={noticeIcon[tone]} className="mt-0.5 shrink-0 text-[18px]" />
        <div>{children}</div>
      </div>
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
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-outline">
      <Icon name="inbox" className="text-[28px] text-slate-300" />
      {children ?? t('common.none')}
    </div>
  );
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
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-on-surface">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-on-surface-variant">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
