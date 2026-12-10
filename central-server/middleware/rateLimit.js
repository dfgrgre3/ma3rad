/**
 * Lightweight in-memory rate-limiting middleware for Express.
 * Uses a fixed-window counter per key with automatic expired-entry cleanup.
 */

function createRateLimiter({
  windowMs = 60_000,
  max = 300,
  message = 'Too many requests, please try again later.',
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
} = {}) {
  const hits = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 30_000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = String(keyGenerator(req) || 'unknown');
    let entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil(Math.max(0, entry.resetAt - now) / 1000);

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      return res.status(429).json({
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message,
        },
      });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
