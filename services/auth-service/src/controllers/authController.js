const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { clients, withFallback, BLOOD_TYPES, CAN_DONATE_TO, CAN_RECEIVE_FROM } = require('@bloodlink/shared');
const { makeReferralCode } = require('../config/db');
const { signToken, setSessionCookie, SESSION_COOKIE_OPTIONS } = require('../services/tokens');

const ACCOUNT_FIELDS = `id, nom, email, telephone, role, ville, cndp_accepted, center_id, center_name,
  center_verified, referral_code, referred_by, created_at`;

/**
 * API composition: the session payload the web app expects = account (this service)
 * + medical profile & eligibility (donor-service). If donor-service is down the user
 * can still sign in; the profile part is simply missing (graceful degradation).
 */
async function composeUser(ctx, account, correlationId) {
  const user = {
    ...account,
    cndp_accepted: Boolean(account.cndp_accepted),
    center_verified: Boolean(account.center_verified),
    eligibility: null,
    compatibility: null
  };
  if (account.role === 'DONOR') {
    const data = await withFallback(
      clients.donor.get(`/internal/profiles/${account.id}`, { correlationId }),
      null,
      'donor profile'
    );
    if (data && data.profile) {
      const { user_id, nom, telephone, ...profile } = data.profile; // the account keeps name & phone
      Object.assign(user, profile, { eligibility: data.eligibility });
    } else {
      user.profile_unavailable = true;
    }
  }
  if (user.groupe_sanguin && BLOOD_TYPES.includes(user.groupe_sanguin)) {
    user.compatibility = {
      canDonateTo: CAN_DONATE_TO[user.groupe_sanguin],
      canReceiveFrom: CAN_RECEIVE_FROM[user.groupe_sanguin]
    };
  }
  user.disponible = user.disponible === undefined ? undefined : Boolean(user.disponible);
  return user;
}

module.exports = function authController(ctx) {
  async function register(req, res) {
    const {
      nom, email, telephone = '', password, role = 'DONOR', groupe_sanguin,
      date_naissance = null, sexe = null, poids = null, ville = '', adresse = '',
      latitude = null, longitude = null, rayon_alerte_km = 10, dernier_don = null,
      cndp_accepted = false, center_name = '', ref_code = ''
    } = req.body || {};

    if (!nom || !email || !password) {
      return res.status(400).json({ success: false, message: 'Full name, email address, and password are required.' });
    }
    const tooLong = [[nom, 100], [email, 254], [password, 72], [telephone, 20], [ville, 80], [adresse, 200], [center_name, 120], [ref_code, 20]]
      .some(([value, max]) => value !== null && value !== undefined && (typeof value !== 'string' || value.length > max));
    if (tooLong) {
      return res.status(400).json({ success: false, message: 'One of the fields has an invalid format or is too long.' });
    }
    if (!cndp_accepted) {
      return res.status(400).json({
        success: false,
        message: 'You must accept the privacy policy (Morocco Law 09-08, CNDP) to create an account.'
      });
    }
    const emailNormalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
    }

    const normalizedRole = role === 'CENTER_AGENT' ? 'CENTER_AGENT' : 'DONOR';
    const bloodGroup = groupe_sanguin ? String(groupe_sanguin).toUpperCase() : null;
    if (normalizedRole === 'DONOR') {
      if (!bloodGroup || !BLOOD_TYPES.includes(bloodGroup)) {
        return res.status(400).json({ success: false, message: 'Please select a valid blood type (O-, O+, A-, A+, B-, B+, AB-, AB+).' });
      }
      if (!ville.trim()) {
        return res.status(400).json({ success: false, message: 'Please enter your city for local alert matching.' });
      }
    } else if (!center_name.trim() || !ville.trim()) {
      return res.status(400).json({ success: false, message: 'Transfusion center name and city are required.' });
    }

    const existing = await ctx.get('SELECT id FROM users WHERE email = ?', [emailNormalized]);
    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'EMAIL_EXISTS',
        message: 'This email is already registered. Would you like to sign in instead?'
      });
    }

    // Saga step 1 (agents): inventory-service creates the PENDING center (UC6).
    let centerId = null;
    if (normalizedRole === 'CENTER_AGENT') {
      const created = await clients.inventory.post('/internal/centers', {
        name: center_name.trim(),
        ville: ville.trim(),
        address: adresse.trim() || ville.trim(),
        latitude: latitude !== null ? parseFloat(latitude) : 33.5731,
        longitude: longitude !== null ? parseFloat(longitude) : -7.5898
      }, { correlationId: req.correlationId });
      centerId = created.center.id;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const inviter = ref_code
      ? await ctx.get('SELECT id, nom FROM users WHERE upper(referral_code) = ?', [String(ref_code).trim().toUpperCase()])
      : null;

    const result = await ctx.run(
      `INSERT INTO users (nom, email, telephone, password, role, ville, cndp_accepted, center_id, center_name, center_verified, referred_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 0, ?)`,
      [nom.trim(), emailNormalized, telephone.trim(), hashedPassword, normalizedRole, ville.trim(),
        centerId, normalizedRole === 'CENTER_AGENT' ? center_name.trim() : null, inviter ? inviter.id : null]
    );
    await ctx.run('UPDATE users SET referral_code = ? WHERE id = ?', [makeReferralCode(result.id), result.id]);

    // Saga step 2 (donors): donor-service creates the medical profile.
    // If it fails, the account is removed (compensation) so no half-created user remains.
    if (normalizedRole === 'DONOR') {
      try {
        const allowedRadii = [5, 10, 20];
        await clients.donor.post('/internal/profiles', {
          user_id: result.id,
          nom: nom.trim(),
          telephone: telephone.trim(),
          groupe_sanguin: bloodGroup,
          date_naissance: date_naissance || null,
          sexe: sexe || null,
          poids: poids !== null && poids !== '' ? parseFloat(poids) : null,
          ville: ville.trim(),
          adresse: adresse.trim(),
          latitude: latitude !== null ? parseFloat(latitude) : null,
          longitude: longitude !== null ? parseFloat(longitude) : null,
          rayon_alerte_km: allowedRadii.includes(Number(rayon_alerte_km)) ? Number(rayon_alerte_km) : 10,
          dernier_don: dernier_don || null,
          referral_code: makeReferralCode(result.id)
        }, { correlationId: req.correlationId, retry: 1 });
      } catch (err) {
        await ctx.run('DELETE FROM users WHERE id = ?', [result.id]);
        console.error('register: donor profile creation failed, account rolled back:', err.message);
        return res.status(503).json({ success: false, message: 'Registration is temporarily unavailable. Please try again in a moment.' });
      }
    }

    const account = await ctx.get(`SELECT ${ACCOUNT_FIELDS} FROM users WHERE id = ?`, [result.id]);
    await ctx.publish('user.registered', {
      userId: account.id,
      nom: account.nom,
      role: account.role,
      ville: account.ville,
      centerId,
      referredBy: inviter ? inviter.id : null
    }, { correlationId: req.correlationId });
    ctx.audit(account, 'USER_REGISTERED', `Registered new ${account.role} account (${account.ville || 'Morocco'})`, req.correlationId);

    const token = signToken(account, false);
    setSessionCookie(res, token, false);
    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: await composeUser(ctx, account, req.correlationId)
    });
  }

  async function login(req, res) {
    const { email, password, rememberMe = false } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Please enter both email and password.' });
    }
    const row = await ctx.get('SELECT * FROM users WHERE email = ?', [email.trim().toLowerCase()]);
    if (!row || !(await bcrypt.compare(password, row.password))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }
    const token = signToken(row, rememberMe);
    setSessionCookie(res, token, rememberMe);
    const account = await ctx.get(`SELECT ${ACCOUNT_FIELDS} FROM users WHERE id = ?`, [row.id]);
    return res.json({
      success: true,
      message: 'Signed in successfully.',
      token,
      user: await composeUser(ctx, account, req.correlationId)
    });
  }

  async function getMe(req, res) {
    const account = await ctx.get(`SELECT ${ACCOUNT_FIELDS} FROM users WHERE id = ?`, [req.user.id]);
    if (!account) return res.status(401).json({ success: false, message: 'Invalid session or user not found.' });
    let stocks = [];
    if (account.role === 'CENTER_AGENT' && account.center_id) {
      const data = await withFallback(
        clients.inventory.get(`/internal/centers/${account.center_id}/stocks`, { correlationId: req.correlationId }),
        { stocks: [] },
        'center stocks'
      );
      stocks = data.stocks || [];
    }
    return res.json({ success: true, user: await composeUser(ctx, account, req.correlationId), stocks });
  }

  async function updateProfile(req, res) {
    const { nom, telephone } = req.body || {};
    if ((nom !== undefined && (typeof nom !== 'string' || nom.length > 100)) ||
        (telephone !== undefined && (typeof telephone !== 'string' || telephone.length > 20))) {
      return res.status(400).json({ success: false, message: 'One of the fields has an invalid format or is too long.' });
    }
    await ctx.run(
      `UPDATE users SET nom = COALESCE(?, nom), telephone = COALESCE(?, telephone), ville = COALESCE(?, ville) WHERE id = ?`,
      [nom ? nom.trim() : null, telephone !== undefined ? telephone.trim() : null,
        typeof req.body.ville === 'string' && req.body.ville.trim() ? req.body.ville.trim() : null, req.user.id]
    );
    const account = await ctx.get(`SELECT ${ACCOUNT_FIELDS} FROM users WHERE id = ?`, [req.user.id]);
    if (account.role === 'DONOR') {
      // The medical part of the profile belongs to donor-service.
      await clients.donor.put(`/internal/profiles/${account.id}`, { ...req.body, nom: account.nom, telephone: account.telephone }, {
        correlationId: req.correlationId
      });
    }
    // New token so the name shown by every service is up to date.
    const token = signToken(account, false);
    setSessionCookie(res, token, false);
    return res.json({ success: true, message: 'Profile updated.', token, user: await composeUser(ctx, account, req.correlationId) });
  }

  async function changePassword(req, res) {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters long.' });
    }
    const row = await ctx.get('SELECT password FROM users WHERE id = ?', [req.user.id]);
    if (!row || !(await bcrypt.compare(String(currentPassword), row.password))) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }
    await ctx.run('UPDATE users SET password = ? WHERE id = ?', [await bcrypt.hash(String(newPassword), 10), req.user.id]);
    return res.json({ success: true, message: 'Password updated successfully.' });
  }

  async function forgotPassword(req, res) {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ success: false, message: 'Please enter your email address.' });
    }
    const user = await ctx.get('SELECT id FROM users WHERE email = ?', [email.trim().toLowerCase()]);
    if (!user) {
      return res.json({ success: true, message: 'If an account exists for this email, a reset code has been generated.' });
    }
    const resetCode = crypto.randomInt(100000, 999999).toString();
    await ctx.run('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?', [resetCode, Date.now() + 15 * 60 * 1000, user.id]);
    // Zero-cost demo: no paid email/SMS provider, the code is shown in the UI.
    return res.json({ success: true, message: 'Reset code generated (valid for 15 minutes).', demoResetCode: resetCode });
  }

  async function resetPassword(req, res) {
    const { email, code, newPassword } = req.body || {};
    if (!email || !code || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, reset code, and new password are required.' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters long.' });
    }
    const user = await ctx.get('SELECT id, reset_token, reset_expires FROM users WHERE email = ?', [String(email).trim().toLowerCase()]);
    if (!user || user.reset_token !== String(code).trim() || Date.now() > user.reset_expires) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset code.' });
    }
    await ctx.run('UPDATE users SET password = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?', [
      await bcrypt.hash(String(newPassword), 10),
      user.id
    ]);
    return res.json({ success: true, message: 'Password reset successfully. You can now sign in.' });
  }

  function logout(req, res) {
    res.clearCookie('bloodlink_token', SESSION_COOKIE_OPTIONS);
    return res.json({ success: true, message: 'Signed out successfully.' });
  }

  return { register, login, getMe, updateProfile, changePassword, forgotPassword, resetPassword, logout };
};
