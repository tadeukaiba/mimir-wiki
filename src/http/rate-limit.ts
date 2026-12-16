import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';

export const byIp = (req: Request) => `ip:${req.ip}`;
/** Only use after the auth guard: keys on the (now verified) bearer token. */
export const byVerifiedToken = (req: Request) =>
  `tok:${createHash('sha256')
    .update(req.headers.authorization ?? '')
    .digest('hex')}`;

const MAX_KEYS = 10_000;

/** Token bucket: `perMin` calls per minute per key. */
export function rateLimit(perMin: number, keyOf: (req: Request) => string): RequestHandler {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const refillPerMs = perMin / 60_000;
  return (req, res, next) => {
    if (perMin <= 0) return next();
    const key = keyOf(req);
    const now = Date.now();
    const b = buckets.get(key) ?? { tokens: perMin, at: now };
    b.tokens = Math.min(perMin, b.tokens + (now - b.at) * refillPerMs);
    b.at = now;
    buckets.delete(key); // re-insert: Map order = least recently used first
    buckets.set(key, b);
    if (buckets.size > MAX_KEYS) {
      // Evict only buckets that are already full again (idle callers); never reset a throttled one.
      for (const [k, v] of buckets) {
        if (buckets.size <= MAX_KEYS) break;
        if (v.tokens + (now - v.at) * refillPerMs >= perMin) buckets.delete(k);
      }
    }
    if (b.tokens < 1) {
      res.set('Retry-After', String(Math.ceil((1 - b.tokens) / refillPerMs / 1000)));
      res.status(429).json({ error: 'rate_limited', error_description: 'Too many requests' });
      return;
    }
    b.tokens -= 1;
    next();
  };
}
