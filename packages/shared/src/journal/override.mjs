// Warnings shown at the moment a person is about to override their own rules,
// built only from their own journal. They never block anything, and they stay
// silent unless the person's own closed trades show a clear cost.

/** Closed trades with a known R needed on each side before a warning is made. */
export const MIN_OVERRIDE_TRADES = 5;
/** The group must average this much R worse than the comparison group. */
export const MIN_OVERRIDE_GAP_R = 0.25;

const r = (value) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;

function average(trades) {
  const known = trades.filter((trade) => Number.isFinite(trade.r));
  if (known.length === 0) return { n: 0, avg: null };
  return { n: known.length, avg: known.reduce((sum, trade) => sum + trade.r, 0) / known.length };
}

/** `worse` is clearly worse than `better`, with enough trades on both sides. */
function clearlyWorse(worse, better) {
  return worse.n >= MIN_OVERRIDE_TRADES && better.n >= MIN_OVERRIDE_TRADES && better.avg - worse.avg >= MIN_OVERRIDE_GAP_R;
}

/**
 * @param {Array<{ r: number | null; fromStrategy: boolean; review: { followedPlan: string | null } | null }>} trades closed trades
 * @param {{ skipped: number; decided: number }} [approvals] orders the person rejected, and all they decided on, lately
 * @returns {{ reject: object | null, manual: object | null }}
 */
export function overrideWarnings(trades, approvals = { skipped: 0, decided: 0 }) {
  const followed = average(trades.filter((trade) => trade.review?.followedPlan === "yes"));
  const broke = average(trades.filter((trade) => trade.review?.followedPlan === "no" || trade.review?.followedPlan === "partly"));
  const rulesCost = clearlyWorse(broke, followed)
    ? `In your journal, trades where you broke your rules averaged ${r(broke.avg)} over ${broke.n} trades, against ${r(followed.avg)} over ${followed.n} where you followed them.`
    : null;

  const manual = average(trades.filter((trade) => trade.fromStrategy === false));
  const system = average(trades.filter((trade) => trade.fromStrategy !== false));
  const manualCost = clearlyWorse(manual, system)
    ? `Your own manual trades averaged ${r(manual.avg)} over ${manual.n} trades, against ${r(system.avg)} over ${system.n} trades your strategies placed.`
    : null;

  const skipShare = approvals.decided >= 10 ? approvals.skipped / approvals.decided : 0;
  const skipNote = skipShare >= 0.3 ? ` You have rejected ${approvals.skipped} of your last ${approvals.decided} orders.` : "";

  return {
    reject: rulesCost
      ? {
          title: "Rejecting this order is a way of overriding your rules",
          detail: `${rulesCost}${skipNote} A rejected order has no result to measure, so this is a reminder, not proof the order would have won. It is your call.`,
        }
      : null,
    manual: manualCost || rulesCost
      ? {
          title: "A manual trade overrides your strategies",
          detail: `${manualCost ?? rulesCost} It is your call.`,
        }
      : null,
  };
}
