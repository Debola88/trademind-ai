// What each plan may do in the strategy tester.
//
// The server enforces these limits (candle downloads, test runs, saved
// strategies); the UI reads the same table to explain them. A null limit means
// unlimited.

export const PLAN_LIMITS = Object.freeze({
  free: Object.freeze({
    label: "Free",
    pairs: Object.freeze(["EUR/USD"]),
    // Entry timeframes a strategy may use (daily and weekly series are always
    // available as trend filters, they are derived from the daily candles).
    entryTimeframes: Object.freeze(["H1", "H4"]),
    // How much entry-timeframe history may be downloaded.
    historyDays: 365,
    testsPerMonth: 5,
    savedStrategies: 2,
  }),
  pro: Object.freeze({
    label: "Pro",
    pairs: Object.freeze(["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]),
    entryTimeframes: Object.freeze(["M15", "H1", "H4"]),
    historyDays: 3650,
    testsPerMonth: null,
    savedStrategies: 50,
  }),
});

export const PLAN_IDS = Object.freeze(Object.keys(PLAN_LIMITS));

const DAY_MS = 24 * 60 * 60 * 1000;

export function getPlanLimits(planId) {
  return PLAN_LIMITS[planId] ?? PLAN_LIMITS.free;
}

/**
 * Decides whether a candle download is allowed.
 * `timeframe` is a strategy timeframe (M15, H1, H4, D1).
 * Returns { ok: true, sinceMs } with the earliest candle time allowed, or
 * { ok: false, status, message }.
 */
export function authorizeCandleRequest(limits, { symbol, timeframe }, nowMs = Date.now()) {
  if (!limits.pairs.includes(symbol)) {
    return {
      ok: false,
      status: 403,
      message: `Your plan does not include ${symbol}. Included pairs: ${limits.pairs.join(", ")}.`,
    };
  }
  // Daily candles are the trend-filter input and are allowed on every plan.
  if (timeframe !== "D1" && !limits.entryTimeframes.includes(timeframe)) {
    return {
      ok: false,
      status: 403,
      message: `Your plan does not include ${timeframe} candles. Included: ${limits.entryTimeframes.join(", ")}.`,
    };
  }
  // History limits apply to entry candles; daily history is cheap and needed
  // for the indicator warm-up, so it is not cut.
  const sinceMs = timeframe === "D1" ? Number.NEGATIVE_INFINITY : nowMs - limits.historyDays * DAY_MS;
  return { ok: true, sinceMs };
}

/** Whether a strategy can run at all on this plan (before any data is fetched). */
export function authorizeStrategy(limits, definition, pairs) {
  const blocked = pairs.filter((pair) => !limits.pairs.includes(pair));
  if (blocked.length > 0) {
    return { ok: false, status: 403, message: `Your plan does not include ${blocked.join(", ")}.` };
  }
  if (!limits.entryTimeframes.includes(definition.entryTimeframe)) {
    return {
      ok: false,
      status: 403,
      message: `Your plan does not include ${definition.entryTimeframe} entries. Included: ${limits.entryTimeframes.join(", ")}.`,
    };
  }
  return { ok: true };
}
