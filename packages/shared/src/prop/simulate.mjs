// Prop-firm challenge simulator.
//
// Rival tools ask the trader to type in a win rate and an average R, and treat
// every trade as independent. This one replays the strategy's own tested
// trades instead: it groups them into the firm's trading days and resamples
// whole weeks of days, so the losing streaks and the several-losses-in-one-day
// clusters that actually break daily loss limits are kept.
//
// It is an estimate. It assumes future trades look like the tested ones, uses
// closed-trade results only (an open trade's floating loss is not modelled, so
// real daily-loss risk is somewhat higher), and risks a fixed share of the
// initial balance on every trade, as most prop traders do.
import { PROFITABLE_DAY_MIN_PCT } from "./rulesets.mjs";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Most closed trades kept in a report's trade log (keeps the saved report small). */
export const TRADE_LOG_MAX = 2000;
/** Weeks of trading days are resampled together. */
const BLOCK_DAYS = 5;
/** A phase still running after this many trading days (about two years) counts as not passing in time. */
const MAX_SIMULATED_DAYS = 500;
const EPSILON = 1e-9;

// ---------------------------------------------------------------------------
// Trade log: the closed test trades packed as integers so they fit in the saved
// report: [entry minutes after base, minutes held, R x 100] per trade.

export function encodeTradeLog(trades) {
  const closed = trades
    .filter((trade) => trade.closedInWindow !== false && trade.exitTime && Number.isFinite(trade.netR))
    .map((trade) => ({ entry: Date.parse(trade.entryTime), exit: Date.parse(trade.exitTime), r: trade.netR }))
    .filter((trade) => Number.isFinite(trade.entry) && Number.isFinite(trade.exit))
    .sort((a, b) => a.exit - b.exit);
  const kept = closed.slice(-TRADE_LOG_MAX);
  if (kept.length === 0) return null;
  const base = Math.floor(Math.min(...kept.map((trade) => trade.entry)) / MINUTE_MS);
  const rows = [];
  for (const trade of kept) {
    rows.push(
      Math.round(trade.entry / MINUTE_MS) - base,
      Math.max(0, Math.round((trade.exit - trade.entry) / MINUTE_MS)),
      Math.round(trade.r * 100),
    );
  }
  return { v: 1, base, rows, dropped: closed.length - kept.length };
}

export function decodeTradeLog(log) {
  if (!log || typeof log !== "object" || log.v !== 1 || !Array.isArray(log.rows) || !Number.isFinite(log.base)) return [];
  const trades = [];
  for (let index = 0; index + 2 < log.rows.length; index += 3) {
    const entryMs = (log.base + Number(log.rows[index])) * MINUTE_MS;
    const exitMs = entryMs + Number(log.rows[index + 1]) * MINUTE_MS;
    const r = Number(log.rows[index + 2]) / 100;
    if (Number.isFinite(entryMs) && Number.isFinite(exitMs) && Number.isFinite(r)) trades.push({ entryMs, exitMs, r });
  }
  return trades.sort((a, b) => a.exitMs - b.exitMs);
}

// ---------------------------------------------------------------------------

/** The firm's trading day a moment falls in (days start at dayResetUtcHour UTC). */
export function tradingDayIndex(timeMs, dayResetUtcHour) {
  return Math.floor((timeMs + (24 - dayResetUtcHour) * 3_600_000) / DAY_MS);
}

/**
 * Every weekday from the first to the last trade, each with the R results of
 * the trades that closed on it (in order). Quiet days are kept as empty days so
 * time limits and "days to pass" are counted in real trading days.
 */
export function tradingDays(trades, dayResetUtcHour) {
  if (trades.length === 0) return [];
  const byDay = new Map();
  for (const trade of trades) {
    const day = tradingDayIndex(trade.exitMs, dayResetUtcHour);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(trade.r);
  }
  const first = Math.min(...byDay.keys());
  const last = Math.max(...byDay.keys());
  const days = [];
  for (let day = first; day <= last; day += 1) {
    const weekday = new Date(day * DAY_MS).getUTCDay();
    const results = byDay.get(day);
    if (results) days.push(results);
    else if (weekday !== 0 && weekday !== 6) days.push([]);
  }
  return days;
}

/** Small, fast, seedable random numbers, so the same inputs always give the same answer. */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** An endless stream of resampled trading days, a week-long block at a time. */
function dayStream(days, random) {
  let block = [];
  return () => {
    if (block.length === 0) {
      const start = Math.floor(random() * days.length);
      for (let offset = 0; offset < BLOCK_DAYS; offset += 1) block.push(days[(start + offset) % days.length]);
    }
    return block.shift();
  };
}

/**
 * Plays one phase on a fresh account. Returns how it ended and how many
 * trading days it took.
 */
export function playPhase(phase, nextDay, { riskPct }) {
  const start = 100; // work in % of the initial balance
  const risk = riskPct;
  const dailyLimit = phase.maxDailyLossPct;
  const maxLoss = phase.maxLossPct;
  let balance = start;
  let peakEndOfDay = start;
  let floor = start - maxLoss;
  let tradedDays = 0;
  let profitableDays = 0;
  let bestDay = 0;
  const dayLimit = phase.maxDays ?? MAX_SIMULATED_DAYS;

  for (let day = 1; day <= Math.min(dayLimit, MAX_SIMULATED_DAYS); day += 1) {
    const results = nextDay();
    const dayStart = balance;
    for (const r of results) {
      balance += r * risk;
      if (dayStart - balance >= dailyLimit - EPSILON) return { outcome: "dailyLoss", days: day };
      if (balance <= floor + EPSILON) return { outcome: "maxLoss", days: day };
    }
    const dayResult = balance - dayStart;
    if (results.length > 0) tradedDays += 1;
    if (dayResult >= PROFITABLE_DAY_MIN_PCT - EPSILON) profitableDays += 1;
    if (dayResult > bestDay) bestDay = dayResult;
    if (phase.maxLossType === "trailing") {
      peakEndOfDay = Math.max(peakEndOfDay, balance);
      floor = Math.min(peakEndOfDay - maxLoss, start);
    }

    const profit = balance - start;
    const consistent = phase.bestDayMaxSharePct == null || bestDay <= (phase.bestDayMaxSharePct / 100) * profit + EPSILON;
    if (profit >= phase.profitTargetPct - EPSILON && profitableDays >= phase.minProfitableDays && consistent) {
      // Missing minimum trading days can be made up with tiny trades.
      const total = day + Math.max(0, phase.minTradingDays - tradedDays);
      if (phase.maxDays != null && total > phase.maxDays) return { outcome: "time", days: phase.maxDays };
      return { outcome: "passed", days: total };
    }
  }
  return { outcome: "time", days: Math.min(dayLimit, MAX_SIMULATED_DAYS) };
}

function percentile(sorted, share) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

/**
 * Runs many challenge attempts from the tested trades.
 * @param {{ trades: Array<{ exitMs: number; r: number }>; ruleset: import("./rulesets.d.mts").PropRuleset; riskPct: number; attempts?: number; seed?: number }} input
 */
export function simulateChallenge({ trades, ruleset, riskPct, attempts = 5000, seed = 1 }) {
  const days = tradingDays(trades, ruleset.dayResetUtcHour);
  if (days.length === 0 || !(riskPct > 0)) return null;
  const random = seededRandom(seed);
  const failed = { dailyLoss: 0, maxLoss: 0, time: 0 };
  const failedInPhase = ruleset.phases.map(() => 0);
  const passDays = [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const nextDay = dayStream(days, random);
    let totalDays = 0;
    let passedAll = true;
    for (let index = 0; index < ruleset.phases.length; index += 1) {
      const result = playPhase(ruleset.phases[index], nextDay, { riskPct });
      totalDays += result.days;
      if (result.outcome !== "passed") {
        failed[result.outcome] += 1;
        failedInPhase[index] += 1;
        passedAll = false;
        break;
      }
    }
    if (passedAll) passDays.push(totalDays);
  }
  passDays.sort((a, b) => a - b);
  const share = (count) => (count / attempts) * 100;
  const passPct = share(passDays.length);
  return {
    attempts,
    riskPct,
    passPct,
    failPct: { dailyLoss: share(failed.dailyLoss), maxLoss: share(failed.maxLoss), time: share(failed.time) },
    failPctByPhase: failedInPhase.map(share),
    medianDaysToPass: percentile(passDays, 0.5),
    slowDaysToPass: percentile(passDays, 0.75),
    expectedAttempts: passDays.length === 0 ? null : attempts / passDays.length,
    tradeCount: trades.length,
    tradingDays: days.length,
  };
}

export const RISK_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** Pass chance at each risk-per-trade step, and the step with the best chance. */
export function scanRisk({ trades, ruleset, attempts = 2000, seed = 1, steps = RISK_STEPS }) {
  const rows = [];
  for (const riskPct of steps) {
    const result = simulateChallenge({ trades, ruleset, riskPct, attempts, seed });
    if (result) rows.push({ riskPct, passPct: result.passPct, failPct: result.failPct, medianDaysToPass: result.medianDaysToPass });
  }
  if (rows.length === 0) return null;
  // Best = highest pass chance; on a tie (within 0.25 points) the lower risk.
  const top = Math.max(...rows.map((row) => row.passPct));
  const best = rows.find((row) => row.passPct >= top - 0.25) ?? rows[0];
  return { rows, best };
}
