const jwt = require('jsonwebtoken');
const { get } = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET || 'bloodlink-pfa-jwt-secret-2026';

function extractToken(req) {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  if (req.cookies && req.cookies.bloodlink_token) {
    return req.cookies.bloodlink_token;
  }
  return null;
}

async function authenticateToken(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please sign in.'
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await get(
      `SELECT id, nom, email, telephone, role, groupe_sanguin, date_naissance, sexe, poids,
              ville, adresse, latitude, longitude, rayon_alerte_km, disponible, dernier_don,
              cndp_accepted, center_id, center_name, center_verified, created_at,
              referral_code, referred_by, precheck_at, precheck_result, precheck_flags, share_prefs
       FROM users WHERE id = ?`,
      [decoded.userId]
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid session or user not found.'
      });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Session expired. Please sign in again.'
    });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access forbidden for your account role.'
      });
    }
    next();
  };
}

module.exports = {
  authenticateToken,
  requireRole,
  JWT_SECRET
};
