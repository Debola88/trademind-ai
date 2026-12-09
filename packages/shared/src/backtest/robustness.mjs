// "Is it overfit?": stress tests for a passing test result.
//
// A result that only works with these exact costs, these exact few best
// trades, this exact stretch of history, these exact settings, or after many
// attempts is probably fitted to the past rather than a real edge. Each check
// below asks one of those questions in plain terms. Everything is computed from
// numbers the test already produced, except the cost check, which re-runs the
// test with costs 50% higher (the caller supplies that result).

/** The share of best trades removed in the "without the best trades" check. */
export const BEST_TRADES_SHARE = 0.05;
/** Costs are raised by this factor in the cost check. */
export const COST_STRESS = 1.5;

const mean = (values) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);

function std(values) {
  if (values.length < 2) return null;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}

/**
 * The z value with `p` of a standard normal distribution below it (Acklam's
 * approximation, accurate to about 1e-9 for 0 < p < 1).
 */
export function normalQuantile(p) {
  if (!(p > 0 && p < 1)) throw new Error("p must be between 0 and 1.");
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - low) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Average R after removing the best `share` of trades (at least one). */
export function withoutBestTrades(rValues, share = BEST_TRADES_SHARE) {
  if (rValues.length < 2) return null;
  const removed = Math.max(1, Math.round(rValues.length * share));
  const kept = [...rValues].sort((a, b) => a - b).slice(0, rValues.length - removed);
  return { removed, avgR: mean(kept) };
}

/** Average R in the older and the newer half of the trades (by time). */
export function halves(trades) {
  if (trades.length < 4) return null;
  const ordered = [...trades].sort((a, b) => a.exitMs - b.exitMs);
  const middle = Math.floor(ordered.length / 2);
  return { firstAvgR: mean(ordered.slice(0, middle).map((trade) => trade.r)), secondAvgR: mean(ordered.slice(middle).map((trade) => trade.r)) };
}

/**
 * Trying many versions and keeping the best makes a lucky one likely. With k
 * versions tried, the average must clear a higher bar: its t-statistic must
 * beat the one-sided 97.5% level split k ways (the same bar as the report's
 * 95% range when only one version was tried).
 */
export function luckCheck(rValues, versionsTried) {
  const tries = Math.max(1, Math.round(versionsTried));
  const spread = std(rValues);
  if (spread === null || spread === 0) return null;
  const t = mean(rValues) / (spread / Math.sqrt(rValues.length));
  const required = normalQuantile(1 - 0.025 / tries);
  return { t, required, tries, passed: t > required };
}

/** Share of the neighbouring settings (from the test's sensitivity table) that still made money. */
export function nearbySettings(sensitivity) {
  const rows = (sensitivity ?? []).filter((row) => row.summary && row.summary.trades > 0 && row.summary.avgR != null);
  if (rows.length < 3) return null;
  const positive = rows.filter((row) => row.summary.avgR > 0).length;
  return { tried: rows.length, positive, share: positive / rows.length };
}

const r2 = (value) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;

/**
 * All checks and the verdict.
 * @param {{ trades: Array<{ exitMs: number; r: number }>; sensitivity?: Array<{ value: unknown; summary: { trades: number; avgR: number | null } }>; versionsTried: number; stressedAvgR?: number | null }} input
 *   stressedAvgR: the average of the higher-costs re-run (null if it took no trades; leave out if it was not run)
 */
export function robustnessVerdict({ trades, sensitivity, versionsTried, stressedAvgR }) {
  const rValues = trades.map((trade) => trade.r);
  const checks = [];

  const luck = luckCheck(rValues, versionsTried);
  if (luck) {
    checks.push({
      id: "luck",
      label: luck.tries === 1 ? "Clear of luck" : `Clear of luck after ${luck.tries} versions tried`,
      passed: luck.passed,
      detail: luck.passed
        ? `The edge is strong enough to survive ${luck.tries === 1 ? "the usual luck test" : `trying ${luck.tries} versions and keeping the best`}.`
        : luck.tries === 1
          ? "The average is not clearly above zero once normal ups and downs are allowed for."
          : `After trying ${luck.tries} versions, one this good is likely by luck alone. Stop tweaking and test it forward.`,
    });
  }
  const best = withoutBestTrades(rValues);
  if (best) {
    checks.push({
      id: "best",
      label: `Without the best ${best.removed} trade${best.removed === 1 ? "" : "s"}`,
      passed: best.avgR > 0,
      detail: best.avgR > 0
        ? `Still ${r2(best.avgR)} a trade without its ${best.removed} best: the profit does not hang on a few big winners.`
        : `Only ${r2(best.avgR)} a trade without its ${best.removed} best: a handful of big winners carry the whole result.`,
    });
  }
  // undefined: the cost re-run was not done. null: it ran but took no trades, which cannot confirm anything.
  if (stressedAvgR === null) {
    checks.push({
      id: "costs",
      label: "Costs 50% higher",
      passed: false,
      detail: "The re-run with costs 50% higher took no trades, so the result could not be confirmed under higher costs.",
    });
  } else if (stressedAvgR !== undefined) {
    checks.push({
      id: "costs",
      label: "Costs 50% higher",
      passed: stressedAvgR > 0,
      detail: stressedAvgR > 0
        ? `Still ${r2(stressedAvgR)} a trade with wider spreads, more slippage and commission.`
        : `Falls to ${r2(stressedAvgR)} a trade with costs 50% higher: the edge is thinner than the costs can wobble.`,
    });
  }
  const split = halves(trades);
  if (split) {
    const both = split.firstAvgR > 0 && split.secondAvgR > 0;
    checks.push({
      id: "halves",
      label: "Older and newer half of the history",
      passed: both,
      detail: both
        ? `Made money in both halves (${r2(split.firstAvgR)} then ${r2(split.secondAvgR)} a trade).`
        : `Made money in only one half (${r2(split.firstAvgR)} then ${r2(split.secondAvgR)} a trade): it may suit one market period only.`,
    });
  }
  const nearby = nearbySettings(sensitivity);
  if (nearby) {
    const ok = nearby.share >= 2 / 3;
    checks.push({
      id: "nearby",
      label: "Nearby settings",
      passed: ok,
      detail: ok
        ? `${nearby.positive} of ${nearby.tried} nearby settings also made money.`
        : `Only ${nearby.positive} of ${nearby.tried} nearby settings made money: it works at a sweet spot, not across a range.`,
    });
  }

  const failed = checks.filter((check) => !check.passed);
  let verdict;
  // Too few trades for any check of the trades themselves: nothing can be judged.
  if (!checks.some((check) => check.id !== "costs")) verdict = "unknown";
  else if (failed.length === 0) verdict = "robust";
  else if (failed.length >= 2 || failed.some((check) => check.id === "luck")) verdict = "overfit";
  else verdict = "fragile";
  // The one reason that matters most, in this order.
  const priority = ["luck", "best", "costs", "halves", "nearby"];
  const reason = failed.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id))[0]?.detail ?? null;
  return { verdict, checks, reason, trades: rValues.length };
}
