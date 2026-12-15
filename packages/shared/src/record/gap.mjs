// The reality gap: what the test said a strategy would earn per trade, against what
// the sealed record shows it earned. Only trades whose opening and closing are both
// in the sealed chain count, so the forward number cannot be picked after the fact.

/** Two-sided 95% t values for small samples (index = degrees of freedom), 1.96 beyond the table. */
const T95 = [NaN, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];
export const GAP_MIN_TRADES = 10;

const toNumber = (value) => {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
};

/**
 * R of each trade sealed as both opened and closed, oldest close first, counting only trades opened
 * after the rules last changed (an edited strategy starts a fresh comparison, as in Strategy Health).
 * @param {{ seq: number, kind: string, sourceKey: string, payload: Record<string, any> }[]} entries oldest first
 */
export function sealedTradeR(entries) {
  let since = 0;
  for (const entry of entries) {
    if (entry.kind === "event" && entry.payload.toVersionId) since = Math.max(since, Date.parse(entry.payload.at) || 0);
  }
  const opened = new Map();
  for (const entry of entries) if (entry.kind === "trade_opened") opened.set(entry.sourceKey, Date.parse(entry.payload.openedAt) || 0);
  const results = [];
  for (const entry of entries) {
    if (entry.kind !== "trade_closed") continue;
    const openedAt = opened.get(entry.payload.tradeSource);
    if (openedAt === undefined || openedAt < since) continue; // Not sealed as opened, or opened under older rules.
    const pnl = toNumber(entry.payload.pnlUsd ?? entry.payload.pnl);
    const risk = toNumber(entry.payload.riskUsd ?? entry.payload.riskAmount);
    if (pnl === null || risk === null || !(risk > 0)) continue;
    results.push({ r: pnl / risk, closedAt: Date.parse(entry.payload.closedAt) || 0 });
  }
  return results.sort((a, b) => a.closedAt - b.closedAt).map((item) => item.r);
}

/**
 * @param {{ avgR: number|null } | null} backtest the pooled result of the test of the running rules
 * @param {number[]} sealedR
 */
export function realityGap(backtest, sealedR) {
  const trades = sealedR.length;
  const testAvgR = backtest?.avgR ?? null;
  const forwardAvgR = trades > 0 ? sealedR.reduce((a, b) => a + b, 0) / trades : null;
  const base = { trades, minTrades: GAP_MIN_TRADES, testAvgR, forwardAvgR, gapR: null, low: null, high: null };
  if (testAvgR === null) return { ...base, verdict: "untested", note: "These rules have no completed test to compare with." };
  if (trades < GAP_MIN_TRADES) return { ...base, verdict: "too_few", note: `${trades} sealed ${trades === 1 ? "trade" : "trades"} so far. Fewer than ${GAP_MIN_TRADES} say very little, so no verdict yet.` };
  const mean = /** @type {number} */ (forwardAvgR);
  const variance = sealedR.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (trades - 1);
  const half = (trades - 1 < T95.length ? T95[trades - 1] : 1.96) * Math.sqrt(variance / trades);
  const low = mean - half;
  const high = mean + half;
  const gapR = mean - testAvgR;
  const result = { ...base, gapR, low, high };
  if (testAvgR > high) return { ...result, verdict: "below", note: "The test promised more than the sealed trades show, beyond what luck usually explains." };
  if (testAvgR < low) return { ...result, verdict: "above", note: "The sealed trades beat the test. Treat that cautiously: a short good run is often luck." };
  return { ...result, verdict: "consistent", note: "The test's average sits inside the range the sealed trades suggest. That is consistent, not proof it will continue." };
}
