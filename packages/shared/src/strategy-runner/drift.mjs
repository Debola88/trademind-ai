// Is a running strategy still behaving like the strategy that was tested?
//
// The backtest gives an average R per trade and how much it varies. Over n
// live trades the total R should land near n × avgR, give or take
// √n × stdR. A total more than 3 of those below expectations happens by
// chance less than once in 700 runs of a strategy that still works, so the
// strategy is paused for its owner to look at, rather than left to keep losing.

export const DRIFT_MIN_TRADES = 10;
export const DRIFT_Z_LIMIT = 3;

/**
 * @param {{ avgR: number | null, stdR: number | null }} backtest  the running version's test (pooled out-of-sample)
 * @param {number[]} liveR  R of each closed live trade of that version
 */
export function liveDrift(backtest, liveR, { minTrades = DRIFT_MIN_TRADES, zLimit = DRIFT_Z_LIMIT } = {}) {
  const trades = liveR.length;
  const totalR = liveR.reduce((sum, r) => sum + r, 0);
  if (backtest.avgR == null || backtest.stdR == null || !(backtest.stdR > 0)) {
    return { status: "untested", trades, totalR, expectedR: null, z: null };
  }
  const expectedR = trades * backtest.avgR;
  if (trades < minTrades) return { status: "too-few-trades", trades, totalR, expectedR, z: null };
  const z = (totalR - expectedR) / (Math.sqrt(trades) * backtest.stdR);
  return { status: z < -zLimit ? "drifted" : "ok", trades, totalR, expectedR, z };
}

/** The reason shown to the user when a strategy is paused for drifting. */
export function driftReason({ trades, totalR, expectedR }) {
  const fmt = (r) => `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}R`;
  return `Its last ${trades} live trades made ${fmt(totalR)}; the test of these rules suggested about ${fmt(expectedR)}. A gap this large is very unlikely if the strategy still works as tested. Review it before running it again.`;
}
