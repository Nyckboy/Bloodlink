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
 * Evaluates donor eligibility according to BloodLink UC1 rules:
 * - Age between 18 and 65 years
 * - Weight >= 50 kg
 * - At least 56 days since last donation (whole blood)
 */
function evaluateEligibility({ date_naissance, poids, dernier_don }) {
  const reasons = [];
  let daysRemaining = 0;
  let nextEligibleDate = null;

  const age = calculateAge(date_naissance);
  if (age !== null && (age < 18 || age > 65)) {
    reasons.push(`Age (${age} years) is outside the eligible 18–65 range.`);
  }

  if (poids !== null && poids !== undefined && poids !== '') {
    const weightNum = parseFloat(poids);
    if (!Number.isNaN(weightNum) && weightNum < 50) {
      reasons.push(`Weight (${weightNum} kg) is below the 50 kg minimum requirement.`);
    }
  }

  if (dernier_don) {
    const last = new Date(dernier_don);
    if (!Number.isNaN(last.getTime())) {
      const next = new Date(last);
      next.setDate(next.getDate() + 56);
      nextEligibleDate = next.toISOString().split('T')[0];

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      next.setHours(0, 0, 0, 0);

      const diffDays = Math.ceil((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays > 0) {
        daysRemaining = diffDays;
        reasons.push(`Recovery period active: ${diffDays} day${diffDays > 1 ? 's' : ''} remaining (eligible on ${nextEligibleDate}).`);
      }
    }
  }

  return {
    eligible: reasons.length === 0,
    age,
    daysRemaining,
    nextEligibleDate,
    reasons,
    summary: reasons.length === 0
      ? 'Eligible to donate'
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
