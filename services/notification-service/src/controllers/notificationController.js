module.exports = function notificationController(ctx, n, push) {
  async function list(req, res) {
    return res.json({ success: true, items: await n.listForUser(req.user.id), unread: await n.unreadCount(req.user.id) });
  }
  async function markRead(req, res) {
    await n.markAllRead(req.user.id);
    return res.json({ success: true });
  }
  async function pushKey(req, res) {
    return res.json({ success: true, publicKey: await push.getPublicKey() });
  }
  async function subscribe(req, res) {
    try {
      await push.saveSubscription(req.user.id, req.body && req.body.subscription);
      return res.json({ success: true, message: 'Notifications enabled on this browser.' });
    } catch (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
  }
  async function unsubscribe(req, res) {
    const endpoint = req.body && typeof req.body.endpoint === 'string' ? req.body.endpoint : '';
    await push.removeSubscription(req.user.id, endpoint);
    return res.json({ success: true, message: 'Notifications disabled on this browser.' });
  }
  return { list, markRead, pushKey, subscribe, unsubscribe };
};
