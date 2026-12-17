const { verifyAccessToken } = require('../config/jwt');
const { SESSION_RESET_MESSAGE } = require('../sessions');

const requireAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  if (decoded.role === 'rider' || decoded.role === 'driver') {
    const db = req.app && req.app.locals && req.app.locals.db;
    if (!db) return res.status(503).json({ error: 'Session verification is unavailable' });
    const user = db.prepare('SELECT auth_version FROM users WHERE id=?').get(decoded.userId);
    if (!user || (decoded.sessionVersion || 0) !== (user.auth_version || 0)) {
      return res.status(401).json({ error: SESSION_RESET_MESSAGE, code: 'SESSION_RESET' });
    }
  }
  req.user = { userId: decoded.userId, role: decoded.role };
  next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }
  next();
};

module.exports = { requireAuth, requireRole };