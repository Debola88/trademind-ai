// A short-lived, in-memory cache for the candles the strategy tester downloads.
// Many tests ask for the same market and timeframe, and each one reads thousands
// of rows from the database, which Neon counts as network transfer. History does
// not change between refreshes, so repeats within a few minutes can be answered
// from memory. Each server instance has its own copy; a cold instance just reads
// the database as before.

export const TESTER_CACHE_TTL_MS = 10 * 60 * 1000;
export const TESTER_CACHE_MAX_ENTRIES = 16;
const DAY_MS = 86_400_000;

type Entry<T> = { expiresAt: number; value: Promise<T> };
const entries = new Map<string, Entry<unknown>>();

/**
 * The earliest time to read from, rounded UP to a whole UTC day so requests made
 * minutes apart share one cache entry. Rounding up never serves more history than
 * the plan allows (at most a day less). No limit (daily candles) stays no limit.
 */
export function cacheSince(sinceMs: number | undefined): number | undefined {
  if (sinceMs === undefined || !Number.isFinite(sinceMs)) return undefined;
  return Math.ceil(sinceMs / DAY_MS) * DAY_MS;
}

/**
 * Returns the cached value for `key`, or runs `load` once (simultaneous callers
 * share the same read). A failed read is not kept.
 */
export function cachedForTester<T>(key: string, load: () => Promise<T>, nowMs = Date.now()): Promise<T> {
  const hit = entries.get(key) as Entry<T> | undefined;
  if (hit && hit.expiresAt > nowMs) {
    // Refresh recency so the busiest markets stay.
    entries.delete(key);
    entries.set(key, hit);
    return hit.value;
  }
  entries.delete(key);
  const value = load();
  entries.set(key, { expiresAt: nowMs + TESTER_CACHE_TTL_MS, value });
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key);
  });
  while (entries.size > TESTER_CACHE_MAX_ENTRIES) {
    const oldest = entries.keys().next().value as string;
    entries.delete(oldest);
  }
  return value;
}

export function clearTesterCache() {
  entries.clear();
}
