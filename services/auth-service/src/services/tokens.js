const jwt = require('jsonwebtoken');

const JWT_SECRET = () => process.env.JWT_SECRET || 'bloodlink-pfa-jwt-secret-2026';

const SESSION_COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', path: '/' };

/** The JWT carries what the gateway needs to route and authorize without a database lookup. */
function signToken(user, rememberMe = false) {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role, nom: user.nom, center_id: user.center_id || null },
    JWT_SECRET(),
    { expiresIn: rememberMe ? '30d' : '24h' }
  );
}

function setSessionCookie(res, token, rememberMe = false) {
  res.cookie('bloodlink_token', token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  });
}

module.exports = { signToken, setSessionCookie, SESSION_COOKIE_OPTIONS, JWT_SECRET };
