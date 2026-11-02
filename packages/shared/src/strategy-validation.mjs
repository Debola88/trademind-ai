// Statistics used to decide whether a strategy has a measurable edge.
//
// Every function works on a list of per-trade results in R (profit or loss as a
// multiple of the initial risk, after costs). The same functions score both
// walk-forward backtests and the live forward-test log, so the two can be
// compared like for like.

/**
 * Minimum evidence before a strategy version is treated as having an edge.
 * These are deliberately strict: 100 trades is still a small sample in FX.
 */
export const GO_LIVE_THRESHOLDS = Object.freeze({
  minTrades: 100,
  minProfitFactor: 1.2,
});

/**
 * Summarises per-trade R values: average R with a 95% confidence interval,
 * win rate, and profit factor (gross winning R / gross losing R).
 */
export function summarizeR(rValues) {
  const values = Array.isArray(rValues)
    ? rValues.filter((value) => Number.isFinite(value))
    : [];
  const trades = values.length;
  if (trades === 0) {
    return {
      trades: 0,
      avgR: null,
      stdR: null,
      ciLowR: null,
      ciHighR: null,
      winRatePct: null,
      profitFactor: null,
      totalR: 0,
    };
  }
  const totalR = values.reduce((sum, value) => sum + value, 0);
  const avgR = totalR / trades;
  const variance = trades > 1
    ? values.reduce((sum, value) => sum + (value - avgR) ** 2, 0) / (trades - 1)
    : 0;
  const stdR = Math.sqrt(variance);
  const margin = trades > 1 ? tCritical95(trades - 1) * (stdR / Math.sqrt(trades)) : null;
  const grossWin = values.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const grossLoss = Math.abs(
    values.filter((value) => value < 0).reduce((sum, value) => sum + value, 0),
  );
  return {
    trades,
    avgR,
    stdR,
    ciLowR: margin === null ? null : avgR - margin,
    ciHighR: margin === null ? null : avgR + margin,
    winRatePct: (values.filter((value) => value > 0).length / trades) * 100,
    // Infinity when there are wins and no losses; null when there are neither.
    profitFactor: grossLoss === 0 ? (grossWin > 0 ? Infinity : null) : grossWin / grossLoss,
    totalR,
  };
}

// Two-sided 95% Student t critical values; converges to 1.96 for large samples.
function tCritical95(degreesOfFreedom) {
  const table = [
    [1, 12.706], [2, 4.303], [3, 3.182], [4, 2.776], [5, 2.571],
    [6, 2.447], [7, 2.365], [8, 2.306], [9, 2.262], [10, 2.228],
    [12, 2.179], [15, 2.131], [20, 2.086], [25, 2.06], [30, 2.042],
    [40, 2.021], [60, 2.0], [120, 1.98],
  ];
  for (const [df, value] of table) {
    if (degreesOfFreedom <= df) return value;
  }
  return 1.96;
}

// Small deterministic PRNG so Monte Carlo results are reproducible.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap Monte Carlo: resamples the trade list with replacement many times,
 * compounding a fixed risk per trade, to show the range of drawdowns and final
 * returns the same edge could plausibly produce in a different order or mix.
 */
export function monteCarloRisk(rValues, { runs = 2000, riskPercent = 1, seed = 42 } = {}) {
  const values = Array.isArray(rValues)
    ? rValues.filter((value) => Number.isFinite(value))
    : [];
  if (values.length === 0 || !(runs > 0) || !(riskPercent > 0)) return null;
  const random = mulberry32(seed);
  const drawdowns = [];
  const returns = [];
  for (let run = 0; run < runs; run += 1) {
    let equity = 1;
    let peak = 1;
    let maxDrawdown = 0;
    for (let index = 0; index < values.length; index += 1) {
      const r = values[Math.floor(random() * values.length)];
      equity *= Math.max(0, 1 + (r * riskPercent) / 100);
      peak = Math.max(peak, equity);
      maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - equity) / peak : 1);
    }
    drawdowns.push(maxDrawdown * 100);
    returns.push((equity - 1) * 100);
  }
  drawdowns.sort((a, b) => a - b);
  returns.sort((a, b) => a - b);
  const percentile = (sorted, p) =>
    sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    runs,
    tradesPerRun: values.length,
    riskPercent,
    medianMaxDrawdownPct: percentile(drawdowns, 0.5),
    p95MaxDrawdownPct: percentile(drawdowns, 0.95),
    medianReturnPct: percentile(returns, 0.5),
    p5ReturnPct: percentile(returns, 0.05),
    probabilityOfLossPct: (returns.filter((value) => value < 0).length / runs) * 100,
  };
}

/**
 * Decides whether a set of results shows a measurable edge. Every check must
 * pass. Passing is evidence, not a guarantee of future results.
 */
export function evaluateGoLiveGate(rValues, thresholds = GO_LIVE_THRESHOLDS) {
  const summary = summarizeR(rValues);
  const checks = [
    {
      id: "sample",
      label: `At least ${thresholds.minTrades} resolved trades`,
      passed: summary.trades >= thresholds.minTrades,
      actual: String(summary.trades),
    },
    {
      id: "expectancy",
      label: "Average R after costs above 0",
      passed: summary.avgR !== null && summary.avgR > 0,
      actual: summary.avgR === null ? "n/a" : `${summary.avgR.toFixed(3)}R`,
    },
    {
      id: "confidence",
      label: "95% confidence interval for average R excludes 0",
      passed: summary.ciLowR !== null && summary.ciLowR > 0,
      actual:
        summary.ciLowR === null || summary.ciHighR === null
          ? "n/a"
          : `${summary.ciLowR.toFixed(3)}R to ${summary.ciHighR.toFixed(3)}R`,
    },
    {
      id: "profit-factor",
      label: `Profit factor at least ${thresholds.minProfitFactor}`,
      passed: summary.profitFactor !== null && summary.profitFactor >= thresholds.minProfitFactor,
      actual:
        summary.profitFactor === null
          ? "n/a"
          : Number.isFinite(summary.profitFactor)
            ? summary.profitFactor.toFixed(2)
            : "no losses",
    },
  ];
  return {
    passed: checks.every((check) => check.passed),
    checks,
    summary,
  };
}
