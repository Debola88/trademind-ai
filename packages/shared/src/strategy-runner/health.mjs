// Strategy Health: one traffic light per running strategy, answering "is it
// still behaving like the strategy I tested?".
//
// Over n live trades the total R should land near n x (test average), give or
// take sqrt(n) x (test spread). The light compares the live total with that range:
//   on_track   inside the range
//   watch      more than 2 spreads below (about 1 run in 40 of a working strategy),
//              or below the test's 95% range for the average after 30 trades
//   off_track  more than 3 spreads below: the drift check pauses these
// Before 10 trades the light stays "early": a few trades say very little.

import { DRIFT_MIN_TRADES, DRIFT_Z_LIMIT } from "./drift.mjs";
import { FORWARD_TEST_TARGET_TRADES } from "./forward-report.mjs";

export const HEALTH_WATCH_Z = 2;
/** Most points sent for the live-versus-test chart. */
export const HEALTH_CURVE_POINTS = 200;

/**
 * @param {{ avgR: number|null, stdR: number|null, ciLowR?: number|null } | null} backtest
 * @param {number[]} liveR  trades of the running version the rules closed, oldest first
 * @param {{ mode: "signals"|"paper"|"broker" }} deployment
 * @param {number[]} [manualR]  trades the person closed by hand (or the kill switch): reported, not compared
 * @param {{ mode: "signals"|"paper"|"broker" }} deployment
 */
export function strategyHealth(backtest, liveR, { mode }, manualR = []) {
  const manual = { manualTrades: manualR.length, manualTotalR: manualR.reduce((sum, r) => sum + r, 0) };
  const result = healthWithoutManual(backtest, liveR, { mode });
  const note = manual.manualTrades > 0
    ? ` ${manual.manualTrades} other trade${manual.manualTrades === 1 ? " was" : "s were"} closed by you or the kill switch (${manual.manualTotalR >= 0 ? "+" : "−"}${Math.abs(manual.manualTotalR).toFixed(2)}R); they are not counted here because the rules did not choose those exits.`
    : "";
  return { ...result, ...manual, reason: result.reason + note };
}

function healthWithoutManual(backtest, liveR, { mode }) {
  const trades = liveR.length;
  const totalR = liveR.reduce((sum, r) => sum + r, 0);
  const avgR = trades > 0 ? totalR / trades : null;
  const base = { trades, targetTrades: FORWARD_TEST_TARGET_TRADES, totalR, avgR, testAvgR: backtest?.avgR ?? null, expectedR: null, z: null };

  if (mode === "signals") {
    return { ...base, level: "signals", label: "Signals only", reason: "It places no trades, so there are no results to compare with the test." };
  }
  if (!backtest || backtest.avgR == null || backtest.stdR == null || !(backtest.stdR > 0)) {
    return { ...base, level: "untested", label: "Not tested", reason: "These rules have no completed test to compare with. Test them in the Strategy Tester." };
  }
  // A test that lost money: "behaving like the test" is not good news, so say that instead of "On track".
  const losingTest = backtest.avgR <= 0 || (backtest.ciHighR != null && backtest.ciHighR <= 0);
  const expectedR = trades * backtest.avgR;
  const z = trades > 0 ? (totalR - expectedR) / (Math.sqrt(trades) * backtest.stdR) : null;
  const withNumbers = { ...base, expectedR, z };
  if (trades === 0) {
    return { ...withNumbers, level: "waiting", label: "No trades yet", reason: "The light comes on once trades close." };
  }
  if (trades < DRIFT_MIN_TRADES) {
    return { ...withNumbers, level: "early", label: "Too early", reason: `${trades} of ${DRIFT_MIN_TRADES} trades before the first verdict. A few trades say very little.` };
  }
  if (z < -DRIFT_Z_LIMIT) {
    return { ...withNumbers, level: "off_track", label: "Off track", reason: "Far below what the test suggested, beyond what bad luck usually explains. It is paused for you to review." };
  }
  if (z < -HEALTH_WATCH_Z) {
    return { ...withNumbers, level: "watch", label: "Watch", reason: "Running below what the test suggested. It may be a rough patch; keep an eye on it before risking more." };
  }
  if (!losingTest && trades >= FORWARD_TEST_TARGET_TRADES && backtest.ciLowR != null && avgR < backtest.ciLowR) {
    return { ...withNumbers, level: "watch", label: "Watch", reason: "Its average is below the range the test suggested, on enough trades to notice." };
  }
  if (losingTest) {
    return { ...withNumbers, level: "losing_test", label: "Matches a losing test", reason: `Its results are in line with its test, but the test itself lost money (${backtest.avgR.toFixed(2)}R a trade on average). Matching a losing test is not a reason to expect profit.` };
  }
  if (z < -1) {
    // Inside the normal range, but on the low side: say so rather than "like the test".
    return { ...withNumbers, level: "on_track", label: "On track", reason: "Below the test so far, but within what bad luck can explain. Nothing to change yet." };
  }
  return { ...withNumbers, level: "on_track", label: "On track", reason: trades >= FORWARD_TEST_TARGET_TRADES ? "Behaving like the test, on enough trades to mean something." : "Behaving like the test so far." };
}

/**
 * Points for the live-versus-test chart: the running total of live R after
 * each trade, with the test's expected total and its likely range (2 spreads).
 * Long histories are thinned to at most HEALTH_CURVE_POINTS points.
 */
export function healthCurve(backtest, liveR) {
  if (!backtest || backtest.avgR == null || backtest.stdR == null || liveR.length === 0) return [];
  const points = [];
  let total = 0;
  const step = Math.max(1, Math.ceil(liveR.length / HEALTH_CURVE_POINTS));
  for (let index = 0; index < liveR.length; index += 1) {
    total += liveR[index];
    const n = index + 1;
    if (n % step !== 0 && n !== liveR.length) continue;
    const expected = n * backtest.avgR;
    const spread = HEALTH_WATCH_Z * Math.sqrt(n) * backtest.stdR;
    points.push({ n, live: total, expected, low: expected - spread, high: expected + spread });
  }
  return points;
}
