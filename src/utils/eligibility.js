const RULES = require('../config/medicalRules');

const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

const CAN_DONATE_TO = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A+', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B+', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB+']
};

const CAN_RECEIVE_FROM = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['O-', 'A-'],
  'A+': ['O-', 'O+', 'A-', 'A+'],
  'B-': ['O-', 'B-'],
  'B+': ['O-', 'O+', 'B-', 'B+'],
  'AB-': ['O-', 'A-', 'B-', 'AB-'],
  'AB+': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']
};

function calculateAge(dateNaissance) {
  if (!dateNaissance) return null;
  const birth = new Date(dateNaissance);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

/**
 * Evaluates donor eligibility according to the Moroccan rules in config/medicalRules.js (M-01):
 * - Age between MIN_AGE and MAX_AGE
 * - Weight >= MIN_WEIGHT_KG
 * - Minimal interval since last donation: 60 days (men) / 90 days (women)
 * - Maximum donations over a rolling 12 months: 5 (men) / 3 (women)
 *
 * options.donationsLast12Months: number of confirmed donations in the last 365 days (optional).
 * This is a PRE-SCREENING only: the physician at the center takes the final decision.
 */
function evaluateEligibility({ date_naissance, poids, dernier_don, sexe }, options = {}) {
  const reasons = [];
  let daysRemaining = 0;
  let nextEligibleDate = null;
  const sex = sexe === 'M' || sexe === 'F' ? sexe : RULES.DEFAULT_SEX;
  const intervalDays = RULES.INTERVAL_DAYS[sex];
  const maxPerYear = RULES.MAX_PER_YEAR[sex];

  const age = calculateAge(date_naissance);
  if (age !== null && (age < RULES.MIN_AGE || age > RULES.MAX_AGE)) {
    reasons.push(`Age (${age} years) is outside the eligible ${RULES.MIN_AGE}–${RULES.MAX_AGE} range.`);
  }

  if (poids !== null && poids !== undefined && poids !== '') {
    const weightNum = parseFloat(poids);
    if (!Number.isNaN(weightNum) && weightNum < RULES.MIN_WEIGHT_KG) {
      reasons.push(`Weight (${weightNum} kg) is below the ${RULES.MIN_WEIGHT_KG} kg minimum requirement.`);
    }
  }

  if (dernier_don) {
    const last = new Date(dernier_don);
    if (!Number.isNaN(last.getTime())) {
      const next = new Date(last);
      next.setDate(next.getDate() + intervalDays);
      nextEligibleDate = next.toISOString().split('T')[0];

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      next.setHours(0, 0, 0, 0);

      const diffDays = Math.ceil((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays > 0) {
        daysRemaining = diffDays;
        reasons.push(`Recovery period active (${intervalDays} days for ${sex === 'M' ? 'men' : 'women'}): ${diffDays} day${diffDays > 1 ? 's' : ''} remaining (eligible on ${nextEligibleDate}).`);
      }
    }
  }

  const yearly = Number(options.donationsLast12Months);
  if (Number.isFinite(yearly) && yearly >= maxPerYear) {
    reasons.push(`Yearly limit reached: ${yearly} donations in the last 12 months (maximum ${maxPerYear} for ${sex === 'M' ? 'men' : 'women'}).`);
  }

  return {
    eligible: reasons.length === 0,
    age,
    sex,
    intervalDays,
    maxPerYear,
    donationsLast12Months: Number.isFinite(yearly) ? yearly : null,
    daysRemaining,
    nextEligibleDate,
    reasons,
    summary: reasons.length === 0
      ? 'Eligible to donate (final check at the center)'
      : 'Temporarily ineligible'
  };
}

module.exports = {
  BLOOD_TYPES,
  CAN_DONATE_TO,
  CAN_RECEIVE_FROM,
  calculateAge,
  evaluateEligibility
};
