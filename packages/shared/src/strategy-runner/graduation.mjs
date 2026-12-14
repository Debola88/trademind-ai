// The path from an idea to real money, one honest step at a time:
//   1. tested on history
//   2. forward tested: enough closed trades on paper or a practice account
//   3. behaving like the test (the health light is "on track")
// Rules that have not made it through all three can still trade a live
// account, but only at a small size, so the first real trades cannot do much
// harm. Once they graduate the size limit is the user's own.

import { FORWARD_TEST_TARGET_TRADES } from "./forward-report.mjs";
import { strategyHealth } from "./health.mjs";

/** The most risk per trade (percent of the account) allowed on a live account before graduating. */
export const PROBATION_MAX_RISK_PERCENT = 0.25;

/**
 * @param {{ backtest: { avgR: number|null, stdR: number|null, ciLowR?: number|null } | null, forwardR: number[] }} input
 *   backtest: the latest completed test of these exact rules; forwardR: R of each closed paper or practice trade of them
 */
export function graduationStatus({ backtest, forwardR }) {
  const trades = forwardR.length;
  const tested = Boolean(backtest && backtest.avgR != null);
  const health = strategyHealth(backtest, forwardR, { mode: "paper" });
  const forwardDone = trades >= FORWARD_TEST_TARGET_TRADES;
  const onTrack = forwardDone && health.level === "on_track";
  const steps = [
    {
      id: "tested",
      label: "Tested on history",
      done: tested,
      detail: tested ? "These exact rules have a completed test." : "Run these exact rules in the Strategy Tester.",
    },
    {
      id: "forward",
      label: `Forward tested: ${Math.min(trades, FORWARD_TEST_TARGET_TRADES)} of ${FORWARD_TEST_TARGET_TRADES} closed trades`,
      done: forwardDone,
      detail: forwardDone ? "Enough paper or practice trades to compare with the test." : "Run it as a forward test (paper) or on a practice account until trades close.",
    },
    {
      id: "onTrack",
      label: "Behaving like the test",
      done: onTrack,
      detail: !forwardDone ? "Judged once there are enough trades." : onTrack ? health.reason : `${health.label}: ${health.reason}`,
    },
  ];
  const graduated = steps.every((step) => step.done);
  return {
    steps,
    graduated,
    forwardTrades: trades,
    level: health.level,
    /** The risk-per-trade ceiling for a live account, or null once graduated. */
    maxRiskPercent: graduated ? null : PROBATION_MAX_RISK_PERCENT,
    message: graduated
      ? "Graduated: these rules behaved like their test on enough forward trades. The size you trade live is your call."
      : `Not graduated yet, so a live account is limited to ${PROBATION_MAX_RISK_PERCENT}% risk per trade. Finish the steps above to lift the limit.`,
  };
}

/** The refusal for a live setup whose risk is above the probation ceiling, or null. */
export function probationRefusal(maxRiskPercent, status) {
  if (status.graduated || status.maxRiskPercent === null) return null;
  if (!(maxRiskPercent > status.maxRiskPercent)) return null;
  const behind = status.forwardTrades >= FORWARD_TEST_TARGET_TRADES && status.level !== "on_track" ? ", running below their test" : "";
  return `These rules have not graduated yet (${status.forwardTrades} of ${FORWARD_TEST_TARGET_TRADES} forward trades${behind}), so a live account is limited to ${status.maxRiskPercent}% risk per trade. Lower the max risk, or forward test them first.`;
}
