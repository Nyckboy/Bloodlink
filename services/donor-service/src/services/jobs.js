/**
 * Planner of donor-service (cahier §3 "Planificateur"): it only PUBLISHES facts;
 * notification-service decides how to tell the donor. job_log makes each fact published once.
 */
module.exports = function jobs(ctx, profiles) {
  async function once(key, publish) {
    const r = await ctx.run(`INSERT OR IGNORE INTO job_log (job_key) VALUES (?)`, [key]);
    if (r.changes > 0) await publish();
    return r.changes > 0;
  }

  async function runDailyJobs() {
    let eligibleAgain = 0;
    let reminders = 0;
    const donors = await ctx.all(`SELECT * FROM donors WHERE dernier_don IS NOT NULL`);
    for (const d of donors) {
      const elig = await profiles.eligibilityFor(d);
      if (elig.eligible && elig.nextEligibleDate) {
        const sent = await once(`eligible-${d.user_id}-${elig.nextEligibleDate}`, () =>
          ctx.publish('donor.eligible.again', { donorId: d.user_id, since: elig.nextEligibleDate }));
        if (sent) eligibleAgain++;
      }
    }
    const tomorrow = await ctx.all(
      `SELECT * FROM appointments WHERE statut = 'BOOKED' AND slot_date = date('now', 'localtime', '+1 day')`
    );
    for (const a of tomorrow) {
      const sent = await once(`reminder-${a.id}`, () =>
        ctx.publish('appointment.reminder', {
          appointmentId: a.id, donorId: a.donor_id, slotDate: a.slot_date, slotTime: a.slot_time,
          centerName: a.center_name, centerAddress: a.center_address
        }));
      if (sent) reminders++;
    }
    return { eligibleAgain, reminders };
  }

  return { runDailyJobs };
};
