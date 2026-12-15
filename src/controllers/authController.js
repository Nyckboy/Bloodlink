const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, run, all, logAudit, makeReferralCode } = require('../config/db');
const { eligibilityFor } = require('../services/donorStats');
const { JWT_SECRET } = require('../middleware/auth');
const { BLOOD_TYPES, CAN_DONATE_TO, CAN_RECEIVE_FROM, evaluateEligibility } = require('../utils/eligibility');

function formatUserPayload(user) {
  const eligibility = user.role === 'DONOR' ? evaluateEligibility(user) : null;
  const compatibility = user.groupe_sanguin && BLOOD_TYPES.includes(user.groupe_sanguin)
    ? {
        canDonateTo: CAN_DONATE_TO[user.groupe_sanguin],
        canReceiveFrom: CAN_RECEIVE_FROM[user.groupe_sanguin]
      }
    : null;

  return {
    ...user,
    disponible: Boolean(user.disponible),
    cndp_accepted: Boolean(user.cndp_accepted),
    center_verified: Boolean(user.center_verified),
    eligibility,
    compatibility
  };
}

const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/'
};

function setSessionCookie(res, token, rememberMe = false) {
  const maxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  res.cookie('bloodlink_token', token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge
  });
}

async function register(req, res) {
  try {
    const {
      nom,
      email,
      telephone = '',
      password,
      role = 'DONOR',
      groupe_sanguin,
      date_naissance = null,
      sexe = null,
      poids = null,
      ville = '',
      adresse = '',
      latitude = null,
      longitude = null,
      rayon_alerte_km = 10,
      dernier_don = null,
      cndp_accepted = false,
      center_name = '',
      ref_code = ''
    } = req.body;

    if (!nom || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Full name, email address, and password are required.'
      });
    }

    const tooLong = [[nom, 100], [email, 254], [password, 72], [telephone, 20], [ville, 80], [adresse, 200], [center_name, 120], [ref_code, 20]]
      .some(([value, max]) => value !== null && value !== undefined && (typeof value !== 'string' || value.length > max));
    if (tooLong) {
      return res.status(400).json({
        success: false,
        message: 'One of the fields has an invalid format or is too long.'
      });
    }

    if (!cndp_accepted) {
      return res.status(400).json({
        success: false,
        message: 'You must accept the privacy policy (Morocco Law 09-08, CNDP) to create an account.'
      });
    }

    const emailNormalized = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailNormalized)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 8 characters long.'
      });
    }

    const normalizedRole = role === 'CENTER_AGENT' ? 'CENTER_AGENT' : 'DONOR';

    if (normalizedRole === 'DONOR') {
      if (!groupe_sanguin || !BLOOD_TYPES.includes(groupe_sanguin.toUpperCase())) {
        return res.status(400).json({
          success: false,
          message: 'Please select a valid blood type (O-, O+, A-, A+, B-, B+, AB-, AB+).'
        });
      }
      if (!ville.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Please enter your city for local alert matching.'
        });
      }
    } else {
      if (!center_name.trim() || !ville.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Transfusion center name and city are required.'
        });
      }
    }

    const existing = await get('SELECT id FROM users WHERE email = ?', [emailNormalized]);
    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'EMAIL_EXISTS',
        message: 'This email is already registered. Would you like to sign in instead?'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const allowedRadii = [5, 10, 20];
    const radius = allowedRadii.includes(Number(rayon_alerte_km)) ? Number(rayon_alerte_km) : 10;
    const bloodGroup = groupe_sanguin ? groupe_sanguin.toUpperCase() : null;
    const weightVal = poids !== null && poids !== '' ? parseFloat(poids) : null;

    let centerId = null;
    if (normalizedRole === 'CENTER_AGENT') {
      const centerRes = await run(
        `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, 'PENDING')`,
        [
          center_name.trim(),
          ville.trim(),
          adresse.trim() || ville.trim(),
          latitude !== null ? parseFloat(latitude) : 33.5731,
          longitude !== null ? parseFloat(longitude) : -7.5898
        ]
      );
      centerId = centerRes.id;
    }

    const result = await run(
      `INSERT INTO users (
        nom, email, telephone, password, role, groupe_sanguin,
        date_naissance, sexe, poids, ville, adresse, latitude, longitude,
        rayon_alerte_km, disponible, dernier_don, cndp_accepted,
        center_id, center_name, center_verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, 0)`,
      [
        nom.trim(),
        emailNormalized,
        telephone.trim(),
        hashedPassword,
        normalizedRole,
        bloodGroup,
        date_naissance || null,
        sexe || null,
        weightVal,
        ville.trim(),
        adresse.trim(),
        latitude !== null ? parseFloat(latitude) : null,
        longitude !== null ? parseFloat(longitude) : null,
        radius,
        dernier_don || null,
        centerId,
        normalizedRole === 'CENTER_AGENT' ? center_name.trim() : null
      ]
    );

    // Referral (S-04): every user gets a personal code; the inviter is credited
    const inviter = ref_code
      ? await get('SELECT id, nom FROM users WHERE upper(referral_code) = ?', [String(ref_code).trim().toUpperCase()])
      : null;
    await run('UPDATE users SET referral_code = ?, referred_by = ? WHERE id = ?', [
      makeReferralCode(result.id),
      inviter ? inviter.id : null,
      result.id
    ]);
    if (inviter) {
      const { notify } = require('../services/notify');
      await notify(inviter.id, {
        type: 'REFERRAL',
        title: `${nom.trim()} joined BloodLink with your invite 🎉`,
        body: 'Thank you for growing the donor community.',
        link: '#donorReferralBox',
        dedupeKey: `referral-${result.id}`
      });
    }

    const user = await get(
      `SELECT id, nom, email, telephone, role, groupe_sanguin, date_naissance, sexe, poids,
              ville, adresse, latitude, longitude, rayon_alerte_km, disponible, dernier_don,
              cndp_accepted, center_name, center_verified, created_at, referral_code
       FROM users WHERE id = ?`,
      [result.id]
    );

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    setSessionCookie(res, token, false);
    await logAudit(user.nom, user.role, 'USER_REGISTERED', `Registered new ${user.role} account (${user.ville || 'Morocco'})`);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: formatUserPayload(user)
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({
      success: false,
      message: 'An unexpected server error occurred during registration.'
    });
  }
}

async function login(req, res) {
  try {
    const { email, password, rememberMe = false } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please enter both email and password.'
      });
    }

    const emailNormalized = email.trim().toLowerCase();
    const user = await get('SELECT * FROM users WHERE email = ?', [emailNormalized]);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: rememberMe ? '30d' : '24h' }
    );

    setSessionCookie(res, token, rememberMe);

    delete user.password;
    delete user.reset_token;
    delete user.reset_expires;

    return res.json({
      success: true,
      message: 'Signed in successfully.',
      token,
      user: formatUserPayload(user)
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error during sign in.'
    });
  }
}

async function getMe(req, res) {
  try {
    const payload = formatUserPayload(req.user);
    if (req.user.role === 'DONOR') payload.eligibility = await eligibilityFor(req.user);
    let stocks = [];
    if (req.user.role === 'CENTER_AGENT') {
      stocks = await all(
        'SELECT groupe_sanguin, unites, seuil_min, updated_at FROM blood_stocks ORDER BY id ASC'
      );
    }

    return res.json({
      success: true,
      user: payload,
      stocks
    });
  } catch (err) {
    console.error('getMe error:', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load user profile.'
    });
  }
}

async function updateProfile(req, res) {
  try {
    const {
      nom,
      telephone,
      ville,
      adresse,
      rayon_alerte_km,
      disponible,
      poids,
      dernier_don
    } = req.body;

    const allowedRadii = [5, 10, 20];
    const radius = rayon_alerte_km !== undefined && allowedRadii.includes(Number(rayon_alerte_km))
      ? Number(rayon_alerte_km)
      : null;

    await run(
      `UPDATE users SET
        nom = COALESCE(?, nom),
        telephone = COALESCE(?, telephone),
        ville = COALESCE(?, ville),
        adresse = COALESCE(?, adresse),
        rayon_alerte_km = COALESCE(?, rayon_alerte_km),
        disponible = COALESCE(?, disponible),
        poids = COALESCE(?, poids),
        dernier_don = COALESCE(?, dernier_don)
       WHERE id = ?`,
      [
        nom ? nom.trim() : null,
        telephone !== undefined ? telephone.trim() : null,
        ville !== undefined ? ville.trim() : null,
        adresse !== undefined ? adresse.trim() : null,
        radius,
        disponible !== undefined ? (disponible ? 1 : 0) : null,
        poids !== undefined && poids !== '' ? parseFloat(poids) : null,
        dernier_don !== undefined ? (dernier_don || null) : null,
        req.user.id
      ]
    );

    const updated = await get(
      `SELECT id, nom, email, telephone, role, groupe_sanguin, date_naissance, sexe, poids,
              ville, adresse, latitude, longitude, rayon_alerte_km, disponible, dernier_don,
              cndp_accepted, center_name, center_verified, created_at
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    return res.json({
      success: true,
      message: 'Profile updated.',
      user: formatUserPayload(updated)
    });
  } catch (err) {
    console.error('updateProfile error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to update profile.'
    });
  }
}

async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.'
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters long.'
      });
    }

    const row = await get('SELECT password FROM users WHERE id = ?', [req.user.id]);
    const valid = await bcrypt.compare(currentPassword, row.password);
    if (!valid) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.'
      });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await run('UPDATE users SET password = ? WHERE id = ?', [hashed, req.user.id]);

    return res.json({
      success: true,
      message: 'Password updated successfully.'
    });
  } catch (err) {
    console.error('changePassword error:', err);
    return res.status(500).json({
      success: false,
      message: 'Error updating password.'
    });
  }
}

async function forgotPassword(req, res) {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Please enter your email address.' });
    }

    const emailNormalized = email.trim().toLowerCase();
    const user = await get('SELECT id FROM users WHERE email = ?', [emailNormalized]);

    if (!user) {
      return res.json({
        success: true,
        message: 'If an account exists for this email, a reset code has been generated.'
      });
    }

    const resetCode = crypto.randomInt(100000, 999999).toString();
    const expires = Date.now() + 15 * 60 * 1000;

    await run('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?', [resetCode, expires, user.id]);

    return res.json({
      success: true,
      message: 'Reset code generated (valid for 15 minutes).',
      demoResetCode: resetCode
    });
  } catch (err) {
    console.error('forgotPassword error:', err);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
}

async function resetPassword(req, res) {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Email, reset code, and new password are required.'
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters long.'
      });
    }

    const user = await get('SELECT id, reset_token, reset_expires FROM users WHERE email = ?', [
      email.trim().toLowerCase()
    ]);

    if (!user || user.reset_token !== code.trim() || Date.now() > user.reset_expires) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset code.'
      });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await run('UPDATE users SET password = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?', [
      hashed,
      user.id
    ]);

    return res.json({
      success: true,
      message: 'Password reset successfully. You can now sign in.'
    });
  } catch (err) {
    console.error('resetPassword error:', err);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
}

function logout(req, res) {
  res.clearCookie('bloodlink_token', SESSION_COOKIE_OPTIONS);
  return res.json({
    success: true,
    message: 'Signed out successfully.'
  });
}

module.exports = {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  logout
};
