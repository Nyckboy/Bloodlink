/**
 * In-app notification + free web push.
 * dedupeKey makes the call idempotent: the same fact delivered twice creates one notification
 * (cahier §7: "les consommateurs d'événements sont idempotents"); a push is sent only for a NEW row.
 */
module.exports = function notifyFactory(ctx, push) {
  async function notify(userId, { type, title, body = '', link = '', dedupeKey = null }) {
    if (!userId) return false;
    const result = await ctx.run(
      `INSERT OR IGNORE INTO notifications (user_id, type, title, body, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, type, title, body, link, dedupeKey]
    );
    const created = result.changes > 0;
    if (created) push.sendPush(userId, { title, body, link }).catch(() => {});
    return created;
  }

  async function notifyMany(userIds, payloadFor) {
    let created = 0;
    for (const id of userIds || []) if (await notify(id, payloadFor(id))) created++;
    return created;
  }

  const listForUser = (userId, limit = 20) =>
    ctx.all(`SELECT id, type, title, body, link, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?`, [userId, limit]);

  const unreadCount = async userId =>
    (await ctx.get(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL`, [userId])).c;

  const markAllRead = userId =>
    ctx.run(`UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL`, [userId]);

  return { notify, notifyMany, listForUser, unreadCount, markAllRead };
};
