// What each plan may do in the strategy tester.
//
// The server enforces these limits (candle downloads, test runs, saved
// strategies); the UI reads the same table to explain them. A null limit means
// unlimited.
//
// Plans decide which markets a user may test. Whether CFDs are offered to a
// user at all (feature flag, country, risk warning) is decided separately in
// instruments/market-access.mjs.

import { ASSET_CLASSES, INSTRUMENT_SYMBOLS, isInstrumentSymbol } from "../instruments/registry.mjs";

export const PLAN_LIMITS = Object.freeze({
  free: Object.freeze({
    label: "Free",
    pairs: Object.freeze(["EUR/USD"]),
    assetClasses: Object.freeze(["fx"]),
    // Entry timeframes a strategy may use (daily and weekly series are always
    // available as trend filters, they are derived from the daily candles).
    entryTimeframes: Object.freeze(["H1", "H4", "D1"]),
    // How much entry-timeframe history may be downloaded.
    historyDays: 365,
    testsPerMonth: 5,
    savedStrategies: 2,
    // Strategies running live (signals or paper trades) at the same time.
    activeDeployments: 1,
    // Strategies described in words and turned into rules by the AI, per UTC
    // day. A Pro feature: the 3-day trial includes it.
    translationsPerDay: 0,
  }),
  pro: Object.freeze({
    label: "Pro",
    // Every market in the instrument registry: FX pairs and CFDs.
    pairs: INSTRUMENT_SYMBOLS,
    assetClasses: ASSET_CLASSES,
    entryTimeframes: Object.freeze(["M15", "H1", "H4", "D1"]),
    historyDays: 3650,
    testsPerMonth: null,
    savedStrategies: 50,
    activeDeployments: 5,
    translationsPerDay: 2,
  }),
});

// Admins (the owner and staff) are not limited. Counts the server compares
// against stay numbers, set far beyond any real use; null means unlimited.
export const ADMIN_LIMITS = Object.freeze({
  ...PLAN_LIMITS.pro,
  label: "Admin",
  historyDays: 3650,
  testsPerMonth: null,
  savedStrategies: 10_000,
  activeDeployments: 1_000,
  translationsPerDay: null,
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
export function authorizeCandleRequest(limits, { symbol, timeframe, purpose = "market" }, nowMs = Date.now()) {
  // Daily closes of an FX pair used only to convert another market's P&L into
  // dollars (EUR/USD for GER40) are reference data, allowed on every plan.
  if (purpose === "conversion" && timeframe === "D1" && isInstrumentSymbol(symbol)) {
    return { ok: true, sinceMs: Number.NEGATIVE_INFINITY };
  }
  if (!limits.pairs.includes(symbol)) {
    return {
      ok: false,
      status: 403,
      message: `Your plan does not include ${symbol}. Included markets: ${limits.pairs.length > 6 ? `${limits.pairs.length} markets` : limits.pairs.join(", ")}.`,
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
