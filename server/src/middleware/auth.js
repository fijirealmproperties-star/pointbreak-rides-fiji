const { verifyAccessToken } = require('../config/jwt');
const { checkDeviceBinding, requestDeviceId } = require('../device-binding');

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
    if (!db) return res.status(503).json({ error: 'Device verification is unavailable' });
    const user = db.prepare('SELECT auth_version FROM users WHERE id=?').get(decoded.userId);
    if (user && (decoded.sessionVersion || 0) !== (user.auth_version || 0)) {
      return res.status(401).json({ error: 'Your session was reset. Please sign in again.', code: 'SESSION_RESET' });
    }
    const deviceId = requestDeviceId(req);
    const binding = checkDeviceBinding(db, decoded.userId, deviceId, {
      allowLegacy: true,
      register: !decoded.deviceId,
    });
    if (!binding.ok || (decoded.deviceId && decoded.deviceId !== deviceId)) {
      const error = binding.ok
        ? { code: 'ACCOUNT_DEVICE_BOUND', error: 'This account is signed in on another device. Sign out there first, then try again. If you no longer have that device, email pointbreakfj@gmail.com to request a device reset.' }
        : binding;
      return res.status(403).json({ error: error.error, code: error.code });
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