const { clients, withFallback, RULES, safeJson, localDateStr } = require('@bloodlink/shared');

const PRECHECK_QUESTIONS = [
  { id: 'unwell', label: 'I have a fever, cold, flu or feel unwell today', delay: 'until fully recovered' },
  { id: 'medication', label: 'I took antibiotics or other medication in the last 7 days', delay: 'depends on the medication' },
  { id: 'tattoo', label: 'I had a tattoo, piercing or acupuncture in the last 4 months', delay: 'usually 4 months' },
  { id: 'dental', label: 'I had dental care, an operation or an endoscopy recently', delay: 'from 1 day to several months' },
  { id: 'pregnancy', label: 'I am pregnant, breastfeeding or gave birth in the last 6 months', delay: 'usually 6 months after birth' },
  { id: 'travel', label: 'I travelled to a malaria or tropical region in the last 4 months', delay: 'usually 4 months' },
  { id: 'risk', label: 'I had a new sexual partner or a risky exposure in the last 4 months', delay: 'usually 4 months' }
];
const PRECHECK_VALID_DAYS = 3;
const SLOT_CAPACITY = 4;

function precheckStatus(donor) {
  if (!donor.precheck_at) return { done: false, valid: false, result: null, flags: [] };
  const ageDays = (Date.now() - new Date(donor.precheck_at).getTime()) / 86400000;
  return {
    done: true,
    valid: ageDays <= PRECHECK_VALID_DAYS,
    at: donor.precheck_at,
    result: donor.precheck_result,
    flags: safeJson(donor.precheck_flags, [])
  };
}

// Regularity streak: consecutive donations given within 30 days after the donor became eligible again
function computeDonorStats(history, donor) {
  const sex = donor.sexe === 'M' || donor.sexe === 'F' ? donor.sexe : RULES.DEFAULT_SEX;
  const interval = RULES.INTERVAL_DAYS[sex];
  const dates = history.map(h => new Date(h.date_don)).filter(d => !Number.isNaN(d.getTime())).sort((a, b) => b - a);
  let streak = dates.length > 0 ? 1 : 0;
  for (let i = 0; i < dates.length - 1; i++) {
    const gap = (dates[i] - dates[i + 1]) / 86400000;
    if (gap <= interval + 30) streak++;
    else break;
  }
  return {
    totalDonations: history.length,
    totalLiters: Number(((history.length * RULES.BAG_VOLUME_ML) / 1000).toFixed(2)),
    livesHelped: history.length * RULES.LIVES_PER_DONATION,
    onTimeStreak: streak,
    dispatchedCount: history.filter(h => h.dispatched_to).length,
    lastDonation: dates[0] ? dates[0].toISOString().split('T')[0] : null
  };
}

function slotTimesFor(center) {
  const [open, close] = String(center.opening_hours || '09:00-16:00').split('-');
  const startH = parseInt(open, 10) || 9;
  const endH = parseInt(close, 10) || 16;
  const times = [];
  for (let h = startH; h < endH; h++) times.push(`${String(h).padStart(2, '0')}:00`);
  return times;
}

module.exports = function donorController(ctx, profiles) {
  async function loadDonor(req, res) {
    const donor = await profiles.getProfile(req.user.id);
    if (!donor) {
      res.status(404).json({ success: false, message: 'Donor profile not found.' });
      return null;
    }
    return donor;
  }

  async function verifiedCenter(centerId, correlationId) {
    try {
      const { center } = await clients.inventory.get(`/internal/centers/${Number(centerId)}`, { correlationId });
      return center && center.status === 'VERIFIED' ? center : null;
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  // GET /api/platform/donor/overview — composed from donor-service data + request-service alerts + reward-service badges
  async function getOverview(req, res) {
    const donor = await loadDonor(req, res);
    if (!donor) return;
    const eligibility = await profiles.eligibilityFor(donor);
    const history = await ctx.all(
      `SELECT id, donor_id, center_id, center_name, center_ville, request_id, community_request_id,
              community_patient, date_don, volume_ml, groupe_sanguin, statut, dispatched_to, dispatched_at, created_at
         FROM donations WHERE donor_id = ? ORDER BY date_don DESC, created_at DESC`,
      [donor.user_id]
    );
    const appointments = await ctx.all(
      `SELECT * FROM appointments WHERE donor_id = ? AND statut = 'BOOKED' ORDER BY slot_date, slot_time`,
      [donor.user_id]
    );

    const [alertsData, rewards] = await Promise.all([
      withFallback(
        clients.request.post('/internal/alerts', {
          donor: {
            id: donor.user_id,
            groupe_sanguin: donor.groupe_sanguin,
            ville: donor.ville,
            latitude: donor.latitude,
            longitude: donor.longitude,
            rayon_alerte_km: donor.rayon_alerte_km
          }
        }, { correlationId: req.correlationId, retry: 1 }),
        { alerts: [], degraded: true },
        'alerts from request-service'
      ),
      withFallback(
        clients.reward.get(`/internal/rewards/${donor.user_id}`, { correlationId: req.correlationId }),
        { badges: [], referral: { invited: 0, donated: 0 }, degraded: true },
        'badges from reward-service'
      )
    ]);

    return res.json({
      success: true,
      user: {
        ...profiles.present(donor),
        email: req.user.email,
        role: req.user.role,
        nom: req.user.nom || donor.nom
      },
      eligibility,
      alerts: alertsData.alerts || [],
      history,
      journey: history.filter(h => h.dispatched_to),
      badges: rewards.badges || [],
      stats: computeDonorStats(history, donor),
      referral: { code: donor.referral_code, invited: rewards.referral?.invited || 0, donated: rewards.referral?.donated || 0 },
      appointments,
      precheck: precheckStatus(donor),
      precheckQuestions: PRECHECK_QUESTIONS,
      legalNotices: RULES.LEGAL_NOTICES,
      degraded: [alertsData.degraded && 'alerts', rewards.degraded && 'badges'].filter(Boolean)
    });
  }

  // POST /donor/precheck — non-binding pre-donation questionnaire (F-03, M-05)
  async function submitPrecheck(req, res) {
    const donor = await loadDonor(req, res);
    if (!donor) return;
    const answers = (req.body && req.body.answers) || {};
    const flags = PRECHECK_QUESTIONS
      .filter(q => answers[q.id] === true)
      .filter(q => !(q.id === 'pregnancy' && donor.sexe === 'M'))
      .map(q => ({ id: q.id, label: q.label, delay: q.delay }));
    const result = flags.length === 0 ? 'GO' : 'CHECK';
    await ctx.run(`UPDATE donors SET precheck_at = ?, precheck_result = ?, precheck_flags = ? WHERE user_id = ?`, [
      new Date().toISOString(), result, JSON.stringify(flags), donor.user_id
    ]);
    return res.json({
      success: true,
      result,
      flags,
      message: result === 'GO'
        ? 'No contra-indication declared. Eat and drink normally before you go. The physician at the center makes the final decision.'
        : 'Some answers may require a waiting period. You are NOT refused: call the center or ask the physician on site before travelling.'
    });
  }

  // PUT /donor/share-prefs — what may appear on the public share card (privacy by default)
  async function updateSharePrefs(req, res) {
    const allowed = ['showBloodType', 'showCity', 'showCenter', 'showName'];
    const prefs = {};
    for (const k of allowed) prefs[k] = (req.body || {})[k] === true;
    await ctx.run(`UPDATE donors SET share_prefs = ? WHERE user_id = ?`, [JSON.stringify(prefs), req.user.id]);
    return res.json({ success: true, prefs, message: 'Sharing preferences saved.' });
  }

  // GET /donor/centers/:centerId/slots?date=YYYY-MM-DD
  async function getCenterSlots(req, res) {
    const center = await verifiedCenter(req.params.centerId, req.correlationId);
    if (!center) return res.status(404).json({ success: false, message: 'Center not found.' });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : localDateStr();
    const booked = await ctx.all(
      `SELECT slot_time, COUNT(*) AS c FROM appointments WHERE center_id = ? AND slot_date = ? AND statut = 'BOOKED' GROUP BY slot_time`,
      [center.id, date]
    );
    const bookedMap = Object.fromEntries(booked.map(b => [b.slot_time, b.c]));
    const now = new Date();
    const slots = slotTimesFor(center).map(time => {
      const past = new Date(`${date}T${time}`) <= now;
      const left = SLOT_CAPACITY - (bookedMap[time] || 0);
      return { time, left: Math.max(0, left), available: !past && left > 0 };
    });
    return res.json({ success: true, center: { id: center.id, name: center.name, opening_hours: center.opening_hours }, date, slots });
  }

  // POST /donor/appointments { center_id, slot_date, slot_time }
  async function bookAppointment(req, res) {
    const donor = await loadDonor(req, res);
    if (!donor) return;
    const { center_id, slot_date, slot_time } = req.body || {};
    const center = await verifiedCenter(center_id, req.correlationId);
    if (!center) return res.status(400).json({ success: false, message: 'Please choose a verified center.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(slot_date || '') || !slotTimesFor(center).includes(slot_time)) {
      return res.status(400).json({ success: false, message: 'Please choose a valid date and time slot.' });
    }
    const when = new Date(`${slot_date}T${slot_time}`);
    if (when <= new Date() || when > new Date(Date.now() + 30 * 86400000)) {
      return res.status(400).json({ success: false, message: 'Appointments can be booked from now up to 30 days ahead.' });
    }
    // Respect the medical interval: no booking before the donor is eligible again (M-01)
    const elig = await profiles.eligibilityFor(donor);
    if (elig.nextEligibleDate && slot_date < elig.nextEligibleDate) {
      return res.status(400).json({ success: false, message: `You can book from ${elig.nextEligibleDate} (recovery period).` });
    }
    const blocking = elig.reasons.filter(r => !r.startsWith('Recovery period'));
    if (blocking.length) return res.status(400).json({ success: false, message: blocking.join(' ') });

    const active = await ctx.get(`SELECT id FROM appointments WHERE donor_id = ? AND statut = 'BOOKED'`, [donor.user_id]);
    if (active) return res.status(400).json({ success: false, message: 'You already have an appointment. Cancel it to book another one.' });
    const taken = await ctx.get(
      `SELECT COUNT(*) AS c FROM appointments WHERE center_id = ? AND slot_date = ? AND slot_time = ? AND statut = 'BOOKED'`,
      [center.id, slot_date, slot_time]
    );
    if (taken.c >= SLOT_CAPACITY) return res.status(409).json({ success: false, message: 'This slot is full. Please choose another one.' });

    const result = await ctx.run(
      `INSERT INTO appointments (donor_id, center_id, center_name, center_address, center_ville, slot_date, slot_time)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [donor.user_id, center.id, center.name, center.address, center.ville, slot_date, slot_time]
    );
    await ctx.publish('appointment.booked', {
      appointmentId: result.id,
      donorId: donor.user_id,
      centerId: center.id,
      centerName: center.name,
      centerAddress: center.address,
      slotDate: slot_date,
      slotTime: slot_time
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'APPOINTMENT_BOOKED', `Booked ${slot_date} ${slot_time} at ${center.name}`, req.correlationId);
    return res.status(201).json({ success: true, message: `Appointment booked at ${center.name} on ${slot_date} at ${slot_time}.` });
  }

  // POST /donor/appointments/:id/cancel
  async function cancelAppointment(req, res) {
    const appt = await ctx.get(`SELECT * FROM appointments WHERE id = ? AND donor_id = ?`, [req.params.id, req.user.id]);
    if (!appt || appt.statut !== 'BOOKED') return res.status(404).json({ success: false, message: 'Appointment not found.' });
    await ctx.run(`UPDATE appointments SET statut = 'CANCELLED' WHERE id = ?`, [appt.id]);
    return res.json({ success: true, message: 'Appointment cancelled. The slot is free for another donor.' });
  }

  // GET /api/platform/public/config — the national medical rules shown in the UI (M-04)
  function getPublicConfig(req, res) {
    return res.json({
      success: true,
      rules: {
        intervalDays: RULES.INTERVAL_DAYS,
        maxPerYear: RULES.MAX_PER_YEAR,
        minAge: RULES.MIN_AGE,
        maxAge: RULES.MAX_AGE,
        minWeightKg: RULES.MIN_WEIGHT_KG,
        livesPerDonation: RULES.LIVES_PER_DONATION,
        bagVolumeMl: RULES.BAG_VOLUME_ML
      },
      legalNotices: RULES.LEGAL_NOTICES
    });
  }

  return { getOverview, submitPrecheck, updateSharePrefs, getCenterSlots, bookAppointment, cancelAppointment, getPublicConfig };
};
