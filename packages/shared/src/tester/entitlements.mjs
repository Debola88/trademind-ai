// What each plan may do in the strategy tester.
//
// The server enforces these limits (candle downloads, test runs, saved
// strategies); the UI reads the same table to explain them. A null limit means
// unlimited.
//
// Plans decide which markets a user may test. Whether CFDs are offered to a
// user at all (feature flag, country, risk warning) is decided separately in
// instruments/market-access.mjs.

import { ASSET_CLASSES, INSTRUMENT_SYMBOLS, isInstrumentSymbol, isReferenceSymbol } from "../instruments/registry.mjs";
import { marketsUsed } from "../strategy-dsl/schema.mjs";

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
    // day. A Pro feature: the 7-day trial includes it.
    translationsPerDay: 0,
    // Prop challenge simulator: "basic" is the pass chance for one preset
    // (FTMO 2-Step); "full" adds every firm, custom rules, the risk finder and
    // Challenge Guard on running strategies.
    propChallenge: "basic",
    // Alerts and trade approvals in Telegram.
    telegramAlerts: false,
    // The "Is it overfit?" check on a test result.
    robustnessCheck: false,
    // Trade journal insights: Free sees the first one, Pro all of them.
    journalInsights: 1,
    // Portfolio Lab: several strategies replayed as one account, with sizing advice.
    portfolioLab: false,
    // Execution quality: slippage and refused orders per broker account.
    executionReport: false,
    // Parameter stability map in the tester.
    stabilityMap: false,
    // Strategy rules that read another market (US 10-year yield, gold, the S&P 500) as a signal.
    crossMarketSignals: false,
    // Connecting MetaTrader at all: with just a login and server on CorraTrade's
    // own MetaApi account (each account costs CorraTrade money), or with the
    // trader's own MetaApi token. Free accounts cannot connect MetaTrader.
    metatraderLogin: false,
    // MetaTrader accounts added by login on CorraTrade's MetaApi at once (about $3 a month each to CorraTrade).
    metatraderAccounts: 0,
    // People the owner can invite to share this plan. Each gets Pro (and costs what a Pro user costs), so it is off until the owner sets it.
    teamSeats: 0,
    teamMemberMetatraderAccounts: 0,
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
    propChallenge: "full",
    telegramAlerts: true,
    robustnessCheck: true,
    journalInsights: null,
    portfolioLab: true,
    executionReport: true,
    stabilityMap: true,
    crossMarketSignals: true,
    metatraderLogin: true,
    metatraderAccounts: 1,
    teamSeats: 0,
    // MetaTrader logins a member may add while their Pro comes only from a team (each costs about $3 a month).
    teamMemberMetatraderAccounts: 1,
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
  metatraderAccounts: 1_000,
  teamSeats: 1_000,
  teamMemberMetatraderAccounts: 1_000,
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
  // Another market read as a signal: Pro only, and a tradable one must be in the plan's markets.
  // Reference markets (US10Y, DE10Y) are signal-only, so the plan switch alone decides them.
  if (purpose === "signal") {
    if (!limits.crossMarketSignals) {
      return { ok: false, status: 403, message: "Using another market as a signal is part of Pro." };
    }
    if (!isReferenceSymbol(symbol) && !limits.pairs.includes(symbol)) {
      return { ok: false, status: 403, message: `Your plan does not include ${symbol}.` };
    }
    if (timeframe !== "D1" && !limits.entryTimeframes.includes(timeframe)) {
      return { ok: false, status: 403, message: `Your plan does not include ${timeframe} candles. Included: ${limits.entryTimeframes.join(", ")}.` };
    }
    return { ok: true, sinceMs: timeframe === "D1" ? Number.NEGATIVE_INFINITY : nowMs - limits.historyDays * DAY_MS };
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
  const others = marketsUsed(definition);
  if (others.length > 0 && !limits.crossMarketSignals) {
    return { ok: false, status: 403, message: "Using another market as a signal is part of Pro." };
  }
  const notIncluded = others.filter((item) => !isReferenceSymbol(item.market) && !limits.pairs.includes(item.market));
  if (notIncluded.length > 0) {
    return { ok: false, status: 403, message: `Your plan does not include ${notIncluded.map((item) => item.market).join(", ")}.` };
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

// ---------------------------------------------------------------- owner-edited limits
//
// The owner can change the numeric limits of each plan from the admin console
// (Settings). Only these numbers are editable; markets and timeframes stay in
// code. `nullable` limits may be set to null, meaning unlimited.

export const EDITABLE_LIMITS = Object.freeze([
  Object.freeze({ key: "historyDays", label: "History available (days)", min: 30, max: 3650, nullable: false }),
  Object.freeze({ key: "testsPerMonth", label: "Tests per month", min: 1, max: 10_000, nullable: true }),
  Object.freeze({ key: "savedStrategies", label: "Saved strategies", min: 1, max: 1000, nullable: false }),
  Object.freeze({ key: "activeDeployments", label: "Strategies running at once", min: 0, max: 100, nullable: false }),
  Object.freeze({ key: "metatraderAccounts", label: "MetaTrader logins included (each costs about $3/month)", min: 0, max: 20, nullable: false }),
  Object.freeze({ key: "teamSeats", label: "Team seats (each member gets this plan's features)", min: 0, max: 100, nullable: false }),
  Object.freeze({ key: "teamMemberMetatraderAccounts", label: "MetaTrader logins per team member (each costs about $3/month)", min: 0, max: 20, nullable: false }),
  Object.freeze({ key: "translationsPerDay", label: "AI strategy write-ups per day", min: 0, max: 100, nullable: false }),
]);

// Features the owner can switch on or off per plan, from the same screen.
export const EDITABLE_SWITCHES = Object.freeze([
  Object.freeze({
    key: "metatraderLogin",
    label: "Connect MetaTrader 4/5",
    note: "Covers every MetaTrader connection: login-only accounts run on CorraTrade's own MetaApi account, which is paid per account, and traders' own MetaApi tokens are included. Switched off, the plan cannot connect MetaTrader at all.",
  }),
]);

/**
 * Checks owner-edited limits: { free?: { key: number|null|boolean }, pro?: {...} }.
 * Numbers for EDITABLE_LIMITS, true/false for EDITABLE_SWITCHES.
 * Returns { ok: true, value } with only known, in-range keys, or { ok: false, error }.
 */
export function validateLimitOverrides(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Send the limits for each plan." };
  const value = {};
  for (const plan of Object.keys(input)) {
    if (!PLAN_IDS.includes(plan)) return { ok: false, error: `Unknown plan "${plan}".` };
    const planInput = input[plan];
    if (!planInput || typeof planInput !== "object") return { ok: false, error: `Send numbers for ${plan}.` };
    value[plan] = {};
    for (const key of Object.keys(planInput)) {
      const toggle = EDITABLE_SWITCHES.find((item) => item.key === key);
      if (toggle) {
        if (typeof planInput[key] !== "boolean") return { ok: false, error: `${toggle.label} must be on or off.` };
        value[plan][key] = planInput[key];
        continue;
      }
      const rule = EDITABLE_LIMITS.find((item) => item.key === key);
      if (!rule) return { ok: false, error: `"${key}" cannot be changed here.` };
      const raw = planInput[key];
      if (raw === null) {
        if (!rule.nullable) return { ok: false, error: `${rule.label} needs a number.` };
        value[plan][key] = null;
        continue;
      }
      if (!Number.isInteger(raw) || raw < rule.min || raw > rule.max) {
        return { ok: false, error: `${PLAN_LIMITS[plan].label}: ${rule.label} must be a whole number from ${rule.min} to ${rule.max}${rule.nullable ? ", or unlimited" : ""}.` };
      }
      value[plan][key] = raw;
    }
  }
  return { ok: true, value };
}

/** The plan table with valid owner edits applied; anything invalid is ignored. */
export function applyLimitOverrides(overrides) {
  const checked = validateLimitOverrides(overrides ?? {});
  const edits = checked.ok ? checked.value : {};
  return Object.freeze(
    Object.fromEntries(PLAN_IDS.map((plan) => [plan, Object.freeze({ ...PLAN_LIMITS[plan], ...(edits[plan] ?? {}) })])),
  );
}
