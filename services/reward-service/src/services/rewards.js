const { clients } = require('@bloodlink/shared');

/**
 * Gamification without money (Law 03-94: donation is free): badges and referral counters,
 * computed from events published by the other services.
 */
module.exports = function rewardsFactory(ctx) {
  async function ensure(userId) {
    await ctx.run(`INSERT OR IGNORE INTO donor_rewards (user_id) VALUES (?)`, [userId]);
  }

  async function onDonorUpdated(p) {
    await ctx.run(
      `INSERT INTO donor_rewards (user_id, groupe_sanguin, total_donations) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET groupe_sanguin = excluded.groupe_sanguin,
         total_donations = excluded.total_donations, updated_at = CURRENT_TIMESTAMP`,
      [p.userId, p.groupe_sanguin, p.totalDonations || 0]
    );
    if ((p.totalDonations || 0) > 0) await ctx.run(`UPDATE referrals SET donated = 1 WHERE referred_id = ?`, [p.userId]);
  }

  async function onUserRegistered(p) {
    if (!p.referredBy) return;
    await ctx.run(`INSERT OR IGNORE INTO referrals (referred_id, referrer_id) VALUES (?, ?)`, [p.userId, p.referredBy]);
  }

  async function onResponse(p) {
    if (p.statut !== 'ACCEPTED') return;
    await ensure(p.donorId);
    await ctx.run(`UPDATE donor_rewards SET rapid_responder = 1 WHERE user_id = ?`, [p.donorId]);
  }

  async function rewardsFor(userId) {
    const r = (await ctx.get(`SELECT * FROM donor_rewards WHERE user_id = ?`, [userId])) || {};
    const donations = r.total_donations || 0;
    const ref = await ctx.get(
      `SELECT COUNT(*) AS invited, COALESCE(SUM(donated), 0) AS donated FROM referrals WHERE referrer_id = ?`,
      [userId]
    );
    const badges = [
      { id: 'first_drop', title: 'First Drop', desc: 'Completed your first verified blood donation', icon: 'water_drop', earned: donations >= 1 },
      { id: 'rapid_responder', title: 'Rapid Responder', desc: 'Accepted an urgent blood alert within 30 minutes', icon: 'bolt',
        earned: Boolean(r.rapid_responder) || donations >= 2 },
      { id: 'rare_hero', title: 'Rare Type Hero', desc: 'Universal or Rh-negative donor supporting critical reserves', icon: 'shield',
        earned: ['O-', 'B-', 'A-', 'AB-'].includes(r.groupe_sanguin) && donations >= 1 },
      { id: 'five_times', title: '5x Lifesaver', desc: 'Complete 5 verified blood donations', icon: 'workspace_premium',
        earned: donations >= 5, progress: `${Math.min(donations, 5)}/5` },
      { id: 'ambassador', title: 'Ambassador', desc: 'A friend joined BloodLink with your invite link', icon: 'campaign', earned: ref.invited >= 1 }
    ];
    return { badges, referral: { invited: ref.invited, donated: ref.donated } };
  }

  /** Rebuild when empty: donors from donor-service, responders from request-service. */
  async function bootstrap({ attempts = 20 } = {}) {
    const row = await ctx.get('SELECT COUNT(*) AS n FROM donor_rewards');
    if (row.n > 0) return;
    for (let i = 0; i < attempts; i++) {
      try {
        const { donors } = await clients.donor.get('/internal/donors/snapshot');
        for (const d of donors) await onDonorUpdated(d);
        const { donorIds } = await clients.request.get('/internal/responders');
        for (const id of donorIds) await onResponse({ donorId: id, statut: 'ACCEPTED' });
        return;
      } catch {
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  }

  return { onDonorUpdated, onUserRegistered, onResponse, rewardsFor, bootstrap };
};
