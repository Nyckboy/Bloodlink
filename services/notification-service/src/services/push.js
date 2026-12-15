const webpush = require('web-push');

/**
 * Free web push (replaces Firebase) — owned by notification-service: standard Push API + VAPID keys.
 * The browser vendors' push services (Chrome, Firefox, Edge, Safari 16.4+) deliver it at no cost.
 * Keys come from the environment, or are generated once and stored in app_settings.
 */

module.exports = function pushFactory(ctx) {
let ready = null;

async function ensureKeys() {
  if (ready) return ready;
  ready = (async () => {
    let publicKey = process.env.VAPID_PUBLIC_KEY;
    let privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) {
      const stored = await ctx.get(`SELECT value FROM app_settings WHERE key = 'vapid'`);
      if (stored) {
        ({ publicKey, privateKey } = JSON.parse(stored.value));
      } else {
        ({ publicKey, privateKey } = webpush.generateVAPIDKeys());
        await ctx.run(`INSERT INTO app_settings (key, value) VALUES ('vapid', ?)`, [JSON.stringify({ publicKey, privateKey })]);
      }
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@bloodlink.ma', publicKey, privateKey);
    return { publicKey };
  })();
  try {
    return await ready;
  } catch (err) {
    ready = null;
    throw err;
  }
}

async function getPublicKey() {
  return (await ensureKeys()).publicKey;
}

async function saveSubscription(userId, sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) {
    throw new Error('Invalid push subscription.');
  }
  const keys = sub.keys || {};
  if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') throw new Error('Invalid push subscription keys.');
  await ctx.run(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [userId, sub.endpoint, keys.p256dh, keys.auth]
  );
}

async function removeSubscription(userId, endpoint) {
  await ctx.run(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`, [userId, endpoint]);
}

async function sendPush(userId, { title, body = '', link = '' }) {
  if (process.env.NODE_ENV === 'test') return 0;
  const subs = await ctx.all(`SELECT * FROM push_subscriptions WHERE user_id = ?`, [userId]);
  if (!subs.length) return 0;
  await ensureKeys();
  const payload = JSON.stringify({ title, body, url: `/${link || ''}` });
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 * 12 });
      sent++;
    } catch (err) {
      // 404/410: the browser unsubscribed — forget it
      if (err.statusCode === 404 || err.statusCode === 410) {
        await ctx.run(`DELETE FROM push_subscriptions WHERE id = ?`, [s.id]);
      }
    }
  }
  return sent;
}

return { getPublicKey, saveSubscription, removeSubscription, sendPush };
};
