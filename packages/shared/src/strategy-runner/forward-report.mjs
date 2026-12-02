// A forward test's results next to the test of the same rules: is the
// strategy behaving live the way it did on history? Live numbers are noisy
// until there are enough trades, so the report says how far along it is
// before it says anything about the results.

import { summarizeR } from "../strategy-validation.mjs";
import { liveDrift } from "./drift.mjs";

/** Closed trades before forward results are worth comparing. */
export const FORWARD_TEST_TARGET_TRADES = 30;

/**
 * @param {{ trades?: number|null, avgR: number|null, stdR: number|null, ciLowR?: number|null, ciHighR?: number|null, winRatePct?: number|null, profitFactor?: number|null } | null} backtest
 *   the pooled out-of-sample result of the running version's latest test, or null if it was never tested
 * @param {number[]} liveR  R of each closed live trade of that version, oldest first
 */
export function forwardTestReport(backtest, liveR) {
  const live = summarizeR(liveR);
  const drift = liveDrift({ avgR: backtest?.avgR ?? null, stdR: backtest?.stdR ?? null }, liveR);
  const progress = Math.min(live.trades / FORWARD_TEST_TARGET_TRADES, 1);

  let verdict;
  let tone;
  if (!backtest || backtest.avgR == null) {
    verdict = "These rules have not been tested, so there is nothing to compare with. Test them in the Strategy Tester.";
    tone = "neutral";
  } else if (live.trades === 0) {
    verdict = "No closed trades yet. Results appear here as trades close.";
    tone = "neutral";
  } else if (drift.status === "drifted") {
    verdict = "Well below what the test predicted, beyond what bad luck usually explains. The strategy was paused for you to review.";
    tone = "negative";
  } else if (live.trades < FORWARD_TEST_TARGET_TRADES) {
    verdict = `Not enough trades yet (${live.trades} of ${FORWARD_TEST_TARGET_TRADES}). Early results swing a lot, so do not judge the strategy on them.`;
    tone = "neutral";
  } else if (backtest.ciLowR != null && live.avgR < backtest.ciLowR) {
    verdict = "Below the range the test suggested. It may be a rough patch or a change in the market; keep watching before trading it for real.";
    tone = "negative";
  } else if (backtest.ciHighR != null && live.avgR > backtest.ciHighR) {
    verdict = "Above the range the test suggested. Good so far, but expect it to come back towards the test's average.";
    tone = "positive";
  } else {
    verdict = "In line with the test, on enough trades to mean something.";
    tone = "positive";
  }

  return {
    targetTrades: FORWARD_TEST_TARGET_TRADES,
    progress,
    live: { trades: live.trades, avgR: live.avgR, winRatePct: live.winRatePct, profitFactor: live.profitFactor, totalR: live.totalR },
    backtest: backtest
      ? { trades: backtest.trades ?? null, avgR: backtest.avgR, winRatePct: backtest.winRatePct ?? null, profitFactor: backtest.profitFactor ?? null, ciLowR: backtest.ciLowR ?? null, ciHighR: backtest.ciHighR ?? null }
      : null,
    verdict,
    tone,
  };
}
