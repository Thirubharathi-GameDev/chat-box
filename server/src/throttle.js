const buckets = new Map();

/**
 * Sliding-window throttle. Returns true when the action is allowed.
 */
export function allow(key, { limit = 20, windowMs = 10000 } = {}) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) return false;
  return true;
}

export function clearThrottle(key) {
  buckets.delete(key);
}

// Periodic cleanup so the map does not grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now - bucket.start > 120000) buckets.delete(key);
  }
}, 60000).unref?.();
