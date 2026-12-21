const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,256}$/;

const DEVICE_ERRORS = {
  required: {
    code: 'DEVICE_ID_REQUIRED',
    error: 'Update the app to sign in with a device-linked account.',
  },
  invalid: {
    code: 'DEVICE_ID_INVALID',
    error: 'This device could not be identified. Update the app and try again.',
  },
  bound: {
    code: 'ACCOUNT_DEVICE_BOUND',
    error: 'This account is signed in on another device. Sign out there first, then try again. If you no longer have that device, email pointbreakfj@gmail.com to request a device reset.',
  },
};

function requestDeviceId(req) {
  const value = req && req.headers && req.headers['x-device-id'];
  return value == null ? null : typeof value === 'string' ? value : '';
}

function checkDeviceBinding(db, userId, deviceId, { allowLegacy = false, register = false } = {}) {
  const binding = db.prepare('SELECT device_id FROM account_devices WHERE user_id=? LIMIT 1').get(userId);

  if (deviceId == null || deviceId === '') {
    if (binding) return { ok: false, ...DEVICE_ERRORS.bound };
    if (allowLegacy && deviceId == null) return { ok: true, legacy: true };
    return { ok: false, ...DEVICE_ERRORS.required };
  }

  if (!DEVICE_ID_PATTERN.test(deviceId)) return { ok: false, ...DEVICE_ERRORS.invalid };

  if (register) {
    db.prepare('INSERT OR IGNORE INTO account_devices (user_id, device_id) VALUES (?,?)').run(userId, deviceId);
  }
  const saved = db.prepare('SELECT 1 AS bound FROM account_devices WHERE user_id=? AND device_id=?')
    .get(userId, deviceId);
  if (!saved) return { ok: false, ...DEVICE_ERRORS.bound };
  return { ok: true, deviceId };
}

module.exports = { checkDeviceBinding, requestDeviceId };
