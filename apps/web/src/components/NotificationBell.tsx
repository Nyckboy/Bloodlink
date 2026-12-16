import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, AppNotification } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { disablePush, enablePush, pushEnabled, pushSupported } from '../lib/push';
import { formatDate, formatDateTime } from '../lib/format';
import { Button } from './ui';

/** Texts come from the type + params, so a notification follows the app language. */
export function useNotificationText() {
  const { t } = useTranslation();
  return (n: AppNotification) => {
    const p = n.params;
    const values = {
      ...p,
      types: Array.isArray(p.bloodTypes) ? p.bloodTypes.join(', ') : '',
      urgency: p.urgency ? t(`status.${p.urgency}`) : '',
      status: p.status ? t(`status.${p.status}`) : '',
      emptyOn: typeof p.emptyOn === 'string' ? formatDate(p.emptyOn) : '',
      donorFirstName: p.donorFirstName ?? '—'
    };
    return {
      title: t(`notifications.types.${n.type}.title`, values),
      body: t(`notifications.types.${n.type}.body`, values)
    };
  };
}

export function NotificationBell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const text = useNotificationText();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [push, setPush] = useState<'on' | 'off' | 'unsupported' | 'denied'>('off');
  const panel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const inbox = await api<{ items: AppNotification[]; unread: number }>('/notifications');
      setItems(inbox.items);
      setUnread(inbox.unread);
    } catch {
      // notification-service down: the bell just stays quiet
    }
  }, []);

  useEffect(() => {
    void load();
    if (!pushSupported()) setPush('unsupported');
    else if (Notification.permission === 'denied') setPush('denied');
    else void pushEnabled().then((on) => setPush(on ? 'on' : 'off'));
  }, [load]);

  // Live: a new notification arrives without reloading the page
  useRealtime<AppNotification>(
    'notification',
    useCallback((n) => {
      setItems((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 30));
      setUnread((u) => u + 1);
    }, [])
  );

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  async function openItem(n: AppNotification) {
    setOpen(false);
    if (!n.readAt) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      void api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
    }
    if (n.link) navigate(n.link);
  }

  async function markAll() {
    await api('/notifications/read', { method: 'POST' });
    setItems((list) => list.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
    setUnread(0);
  }

  async function togglePush() {
    try {
      if (push === 'on') {
        await disablePush();
        setPush('off');
      } else {
        const ok = await enablePush();
        setPush(ok ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off');
      }
    } catch {
      setPush('off');
    }
  }

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-stone-700 hover:bg-stone-100"
        aria-label={t('notifications.open')}
        aria-expanded={open}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -end-0.5 -top-0.5 min-w-5 rounded-full bg-red-700 px-1 text-center text-xs font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute end-0 z-[1100] mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-stone-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
            <h2 className="font-semibold">{t('notifications.title')}</h2>
            {unread > 0 && (
              <button type="button" onClick={markAll} className="text-sm text-red-700 hover:underline">
                {t('notifications.markAll')}
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-stone-500">{t('notifications.empty')}</li>
            )}
            {items.map((n) => {
              const { title, body } = text(n);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openItem(n)}
                    className={`block w-full px-4 py-3 text-start hover:bg-stone-50 ${n.readAt ? '' : 'bg-red-50/60'}`}
                  >
                    <span className="flex items-start gap-2">
                      {!n.readAt && (
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-700"
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        <span className="block text-sm font-medium">{title}</span>
                        <span className="block text-sm text-stone-600">{body}</span>
                        <span className="block text-xs text-stone-400">{formatDateTime(n.createdAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-stone-100 px-4 py-3 text-sm">
            {push === 'unsupported' && (
              <span className="text-stone-500">{t('notifications.pushUnsupported')}</span>
            )}
            {push === 'denied' && <span className="text-stone-500">{t('notifications.pushDenied')}</span>}
            {push === 'off' && (
              <Button size="sm" variant="secondary" onClick={togglePush}>
                {t('notifications.enablePush')}
              </Button>
            )}
            {push === 'on' && (
              <span className="flex items-center justify-between gap-2 text-green-800">
                {t('notifications.pushOn')}
                <Button size="sm" variant="ghost" onClick={togglePush}>
                  {t('notifications.disablePush')}
                </Button>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
