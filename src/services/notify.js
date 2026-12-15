const { run, all, get } = require('../config/db');
const { sendPush } = require('./push');

/**
 * In-app notification (stands in for the future notification-service + Firebase push).
 * dedupeKey makes the call idempotent: the same event delivered twice creates one notification
 * (cahier §7: "les consommateurs d'événements sont idempotents").
 */
async function notify(userId, { type, title, body = '', link = '', dedupeKey = null }) {
  try {
    const result = await run(
      `INSERT OR IGNORE INTO notifications (user_id, type, title, body, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, type, title, body, link, dedupeKey]
    );
    const created = result.changes > 0;
    // Free web push to the user's browsers (only for new notifications, never duplicates)
    if (created) sendPush(userId, { title, body, link }).catch(() => {});
    return created;
  } catch (err) {
    // A notification failure must never block the business action (cahier §5, Disponibilité)
    console.error('notify error:', err.message);
    return false;
  }
}

async function notifyMany(userIds, payloadFor) {
  for (const id of userIds) {
    await notify(id, payloadFor(id));
  }
}

async function listForUser(userId, limit = 20) {
  return all(
    `SELECT id, type, title, body, link, created_at, read_at FROM notifications
      WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
    [userId, limit]
  );
}

async function unreadCount(userId) {
  const row = await get(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL`, [userId]);
  return row.c;
}

async function markAllRead(userId) {
  await run(`UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL`, [userId]);
}

module.exports = { notify, notifyMany, listForUser, unreadCount, markAllRead };
