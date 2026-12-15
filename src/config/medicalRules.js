/**
 * Moroccan whole-blood donation rules (M-01).
 *
 * Values from the decree cited by the press (Le360, SNRT, Hespress — Dec. 2026 research).
 * They MUST be validated with the CNTS / regional CRTS before production, which is why
 * they live in one configuration file and can be overridden by environment variables.
 *
 * BloodLink only pre-screens: the final decision is always taken by the physician at
 * the transfusion center (M-04, M-05).
 */
const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

module.exports = {
  MIN_AGE: num('BL_MIN_AGE', 18),
  MAX_AGE: num('BL_MAX_AGE', 65),
  MIN_WEIGHT_KG: num('BL_MIN_WEIGHT_KG', 50),

  // Minimal interval between two whole-blood donations, in days
  INTERVAL_DAYS: {
    M: num('BL_INTERVAL_DAYS_M', 60), // 2 months
    F: num('BL_INTERVAL_DAYS_F', 90) // 3 months
  },

  // Maximum number of whole-blood donations over a rolling 12 months
  MAX_PER_YEAR: {
    M: num('BL_MAX_PER_YEAR_M', 5),
    F: num('BL_MAX_PER_YEAR_F', 3)
  },

  // When sex is unknown, apply the most protective rule
  DEFAULT_SEX: 'F',

  // Standard whole-blood bag volume (ml)
  BAG_VOLUME_ML: 450,

  // Common communication figure used by transfusion services: "one donation can help up to 3 patients"
  LIVES_PER_DONATION: 3,

  LEGAL_NOTICES: [
    'Blood donation in Morocco is voluntary and free (Law 03-94): never pay or accept money.',
    'BloodLink pre-screens only. Final fitness to donate is decided by the physician at the transfusion center.',
    'BloodLink does not replace medical advice.'
  ]
};
