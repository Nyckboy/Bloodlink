/** reward-service database (reward.db): facts needed for badges and the referral program. */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS donor_rewards (
      user_id INTEGER PRIMARY KEY,
      groupe_sanguin TEXT,
      total_donations INTEGER DEFAULT 0,
      rapid_responder INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS referrals (
      referred_id INTEGER PRIMARY KEY,
      referrer_id INTEGER NOT NULL,
      donated INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);
  `);
}

module.exports = { schema };
