const { all } = require('../config/db');
const { eligibilityFor } = require('./donorStats');
const { notify } = require('./notify');
const { runShortageAlerts } = require('./forecast');

/**
 * Planner (cahier §3 "Planificateur", scénario C) — stand-in for reward-service + node-cron.
 * Every run is idempotent thanks to notification dedupe keys, so running it at start-up
 * and every few hours never sends the same reminder twice.
 */
async function runDailyJobs() {
  let eligibleAgain = 0;
  let reminders = 0;

  // donor.eligible.again — donors whose recovery period is over
  const donors = await all(
    `SELECT * FROM users WHERE role = 'DONOR' AND dernier_don IS NOT NULL`
  );
  for (const d of donors) {
    const elig = await eligibilityFor(d);
    if (elig.eligible && elig.nextEligibleDate) {
      await notify(d.id, {
        type: 'ELIGIBLE_AGAIN',
        title: 'You can donate blood again 🩸',
        body: 'Your recovery period is over. Book a slot or answer an alert near you.',
        link: '#donorAppointmentsSection',
        dedupeKey: `eligible-again-${d.id}-${elig.nextEligibleDate}`
      });
      eligibleAgain++;
    }
  }

  // Appointment reminder the day before (F-02)
  const tomorrow = await all(
    `SELECT a.*, bc.name AS center_name, bc.address AS center_address
       FROM appointments a JOIN blood_centers bc ON a.center_id = bc.id
      WHERE a.statut = 'BOOKED' AND a.slot_date = date('now', 'localtime', '+1 day')`
  );
  for (const a of tomorrow) {
    await notify(a.donor_id, {
      type: 'APPOINTMENT_REMINDER',
      title: `Reminder: donation tomorrow at ${a.slot_time}`,
      body: `${a.center_name}, ${a.center_address}. Fill in the 2-minute pre-check and bring your ID card.`,
      link: '#donorPrecheckBox',
      dedupeKey: `appt-reminder-${a.id}`
    });
    reminders++;
  }

  // Shortage forecast: invite eligible donors before a blood type runs out
  const { shortages, invited } = await runShortageAlerts();

  return { eligibleAgain, reminders, shortages: shortages.length, invited };
}

function startScheduler(intervalHours = 6) {
  const tick = () => runDailyJobs().catch(err => console.error('scheduler error:', err.message));
  tick();
  const timer = setInterval(tick, intervalHours * 3600 * 1000);
  timer.unref();
  return timer;
}

module.exports = { runDailyJobs, startScheduler };
