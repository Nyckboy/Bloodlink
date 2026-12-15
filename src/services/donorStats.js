const { get } = require('../config/db');
const { evaluateEligibility } = require('../utils/eligibility');

async function countDonationsLast12Months(donorId) {
  const row = await get(
    `SELECT COUNT(*) AS c FROM donations
      WHERE donor_id = ? AND statut = 'CONFIRMED' AND date(date_don) >= date('now', '-365 days')`,
    [donorId]
  );
  return row.c;
}

/** Full eligibility (interval + yearly cap) for a donor row. */
async function eligibilityFor(user) {
  const donationsLast12Months = await countDonationsLast12Months(user.id);
  return evaluateEligibility(user, { donationsLast12Months });
}

module.exports = { countDonationsLast12Months, eligibilityFor };
