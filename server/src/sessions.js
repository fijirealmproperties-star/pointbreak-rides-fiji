const SESSION_RESET_MESSAGE = 'Your session was reset. Please sign in again.';

function invalidateUserSessions(io, userId, { notify = true } = {}) {
  if (!io || typeof io.to !== 'function') return;
  const room = `user:${userId}`;
  if (notify) {
    io.to(room).emit('session_reset', {
      code: 'SESSION_RESET',
      message: SESSION_RESET_MESSAGE,
    });
  }
  if (typeof io.in === 'function') io.in(room).disconnectSockets(true);
}

module.exports = { SESSION_RESET_MESSAGE, invalidateUserSessions };
