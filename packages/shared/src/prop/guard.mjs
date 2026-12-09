// Challenge Guard: keeps a running strategy inside a prop firm's limits.
//
// It follows the strategy's own closed trades since the challenge started,
// counting each trade as its result in R times the risk per trade (the same
// accounting as the challenge simulator), and acts at `bufferPct` of each limit
// (80% by default) so a slip or a gap does not take the account over the line.
// It only sees this strategy's trades, not anything else on the account.
import { normalizeRuleset, PROFITABLE_DAY_MIN_PCT } from "./rulesets.mjs";
import { tradingDayIndex } from "./simulate.mjs";

export const DEFAULT_BUFFER_PCT = 80;
const EPSILON = 1e-9;

/** Cleans a challenge setup from the browser or the database; null when unusable. */
export function normalizeChallengeSetup(input) {
  if (!input || typeof input !== "object") return null;
  const ruleset = normalizeRuleset(input.ruleset);
  if (!ruleset) return null;
  const riskPct = Number(input.riskPct);
  if (!(riskPct >= 0.05 && riskPct <= 5)) return null;
  const phaseIndex = Number.isInteger(input.phaseIndex) && input.phaseIndex >= 0 && input.phaseIndex < ruleset.phases.length ? input.phaseIndex : 0;
  const bufferPct = Number.isFinite(Number(input.bufferPct)) ? Math.min(100, Math.max(50, Number(input.bufferPct))) : DEFAULT_BUFFER_PCT;
  const startedAt = typeof input.startedAt === "string" && Number.isFinite(Date.parse(input.startedAt)) ? new Date(input.startedAt).toISOString() : null;
  if (!startedAt) return null;
  return { ruleset, phaseIndex, riskPct, bufferPct, startedAt };
}

/**
 * Where the challenge stands, in % of the initial balance.
 * @param {{ setup: ReturnType<typeof normalizeChallengeSetup>; trades: Array<{ closedMs: number; r: number }>; openTrades?: number; nowMs: number }} input
 */
export function challengeState({ setup, trades, openTrades = 0, nowMs }) {
  const phase = setup.ruleset.phases[setup.phaseIndex];
  const reset = setup.ruleset.dayResetUtcHour;
  const startMs = Date.parse(setup.startedAt);
  const today = tradingDayIndex(nowMs, reset);
  const ordered = trades.filter((trade) => trade.closedMs >= startMs && Number.isFinite(trade.r)).sort((a, b) => a.closedMs - b.closedMs);

  let balance = 100;
  let peakEndOfDay = 100;
  let floor = 100 - phase.maxLossPct;
  let worstDailyLoss = 0;
  let lowestBalance = 100;
  let belowFloor = false;
  let tradedDays = 0;
  let profitableDays = 0;
  let bestDay = 0;
  let day = null;
  let dayStart = 100;
  const closeDay = () => {
    if (day === null) return;
    const result = balance - dayStart;
    tradedDays += 1;
    if (result >= PROFITABLE_DAY_MIN_PCT - EPSILON) profitableDays += 1;
    if (result > bestDay) bestDay = result;
    if (phase.maxLossType === "trailing" && day < today) {
      peakEndOfDay = Math.max(peakEndOfDay, balance);
      floor = Math.min(peakEndOfDay - phase.maxLossPct, 100);
    }
  };
  for (const trade of ordered) {
    const tradeDay = tradingDayIndex(trade.closedMs, reset);
    if (tradeDay !== day) {
      closeDay();
      day = tradeDay;
      dayStart = balance;
    }
    balance += trade.r * setup.riskPct;
    worstDailyLoss = Math.max(worstDailyLoss, dayStart - balance);
    lowestBalance = Math.min(lowestBalance, balance);
    // Checked after every trade: a trailing floor can be crossed mid-day and recovered by the close.
    if (balance <= floor + EPSILON) belowFloor = true;
  }
  closeDay();

  const todayStart = day === today ? dayStart : balance;
  const lossToday = Math.max(0, todayStart - balance);
  const profit = balance - 100;
  const openRisk = openTrades * setup.riskPct;
  const buffer = setup.bufferPct / 100;
  const guardFloor = floor + (1 - buffer) * phase.maxLossPct;
  const consistent = phase.bestDayMaxSharePct == null || bestDay <= (phase.bestDayMaxSharePct / 100) * profit + EPSILON;
  const breached = worstDailyLoss >= phase.maxDailyLossPct - EPSILON || lowestBalance <= 100 - phase.maxLossPct + EPSILON || belowFloor;
  const targetReached = profit >= phase.profitTargetPct - EPSILON && profitableDays >= phase.minProfitableDays && consistent;

  return {
    phaseName: phase.name,
    phaseIndex: setup.phaseIndex,
    phaseCount: setup.ruleset.phases.length,
    profitPct: profit,
    targetPct: phase.profitTargetPct,
    lossTodayPct: lossToday,
    dailyLimitPct: phase.maxDailyLossPct,
    /** Room left today before the guard (not the firm) stops new trades, after open trades' risk. */
    dailyRoomPct: buffer * phase.maxDailyLossPct - lossToday - openRisk,
    floorPct: floor - 100,
    maxLossPct: phase.maxLossPct,
    /** Room left before the guard's floor, after open trades' risk. */
    maxLossRoomPct: balance - openRisk - guardFloor,
    tradedDays,
    minTradingDays: phase.minTradingDays,
    profitableDays,
    minProfitableDays: phase.minProfitableDays,
    breached,
    targetReached,
    trades: ordered.length,
  };
}

const fmt = (value) => `${(Math.round(value * 100) / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/**
 * What to do with a new trade of `newRiskPct` (% of the account at risk).
 * skip: leave this trade (the daily room comes back tomorrow).
 * pause: stop the strategy until the user decides (target reached, or close to the max loss).
 */
export function guardDecision(state, { newRiskPct }) {
  if (state.breached) {
    return {
      action: "pause",
      kind: "breached",
      reason: `Challenge Guard: this strategy's closed trades have already reached the firm's ${fmt(state.dailyLimitPct)} daily or overall loss limit, so it was paused. Check the challenge account with the firm.`,
    };
  }
  if (state.targetReached) {
    const short = Math.max(0, state.minTradingDays - state.tradedDays);
    return {
      action: "pause",
      kind: "target",
      reason: `Challenge Guard: the ${state.phaseName} profit target (${fmt(state.targetPct)}) is reached, so the strategy was paused to protect it.${short > 0 ? ` The firm needs ${short} more trading day${short === 1 ? "" : "s"}: place a very small trade on each.` : ""}`,
    };
  }
  if (newRiskPct > state.dailyRoomPct + EPSILON) {
    return {
      action: "skip",
      kind: "daily",
      reason: `Challenge Guard skipped this trade: ${fmt(state.lossTodayPct)} lost today, and another ${fmt(newRiskPct)} loss could break the ${fmt(state.dailyLimitPct)} daily limit. Trading resumes on the next trading day.`,
    };
  }
  if (newRiskPct > state.maxLossRoomPct + EPSILON) {
    return {
      action: "pause",
      kind: "max_loss",
      reason: `Challenge Guard: the account is ${fmt(-state.profitPct > 0 ? -state.profitPct : 0)} down, and another loss could come too close to the firm's max loss, so the strategy was paused.`,
    };
  }
  return { action: "allow" };
}
