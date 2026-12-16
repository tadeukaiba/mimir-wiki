import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';

/** Token bucket per caller (bearer token, or IP when there is none): `perMin` calls per minute. */
export function rateLimit(perMin: number): RequestHandler {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const refillPerMs = perMin / 60_000;
  return (req, res, next) => {
    if (perMin <= 0) return next();
    const auth = req.headers.authorization;
    const key = auth ? createHash('sha256').update(auth).digest('hex') : `ip:${req.ip}`;
    const now = Date.now();
    const b = buckets.get(key) ?? { tokens: perMin, at: now };
    b.tokens = Math.min(perMin, b.tokens + (now - b.at) * refillPerMs);
    b.at = now;
    if (b.tokens < 1) {
      buckets.set(key, b);
      res.set('Retry-After', String(Math.ceil((1 - b.tokens) / refillPerMs / 1000)));
      res.status(429).json({ error: 'rate_limited', error_description: 'Too many requests' });
      return;
    }
    b.tokens -= 1;
    buckets.set(key, b);
    if (buckets.size > 10_000) buckets.delete(buckets.keys().next().value!);
    next();
  };
}
