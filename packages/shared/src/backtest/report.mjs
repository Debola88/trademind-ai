// Builds the test report shown to users and printed by the CLI.
//
// Input is the list of walk-forward results (one per pair). Everything here is
// computed from out-of-sample trades only. Each trade needs: symbol, direction,
// entryTime, exitReason, netR, closedInWindow.
import { evaluateGoLiveGate, monteCarloRisk, summarizeR } from "../strategy-validation.mjs";
import { encodeTradeLog } from "../prop/simulate.mjs";

const SESSIONS = [
  { key: "Asia (00-07 UTC)", from: 0, to: 7 },
  { key: "London (07-12 UTC)", from: 7, to: 12 },
  { key: "London/New York (12-17 UTC)", from: 12, to: 17 },
  { key: "New York late (17-24 UTC)", from: 17, to: 24 },
];

function groupBy(trades, keyOf) {
  const groups = new Map();
  for (const trade of trades) {
    const key = keyOf(trade);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(trade);
  }
  return groups;
}

function toRows(groups, order) {
  const rows = [...groups.entries()].map(([key, trades]) => ({
    key,
    summary: summarizeR(trades.map((trade) => trade.netR)),
  }));
  if (order) rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  else rows.sort((a, b) => String(a.key).localeCompare(String(b.key)));
  return rows;
}

export function sessionOf(entryTime) {
  const hour = new Date(entryTime).getUTCHours();
  return SESSIONS.find((session) => hour >= session.from && hour < session.to).key;
}

export function buildReport(results, { monteCarloRuns = 2000, riskPercent = 1 } = {}) {
  const trades = results.flatMap((result) => result.outOfSampleTrades);
  const rValues = trades.map((trade) => trade.netR);
  const total = trades.length;

  const byExitReason = toRows(groupBy(trades, (trade) => trade.exitReason ?? "Open at window end")).map((row) => ({
    ...row,
    sharePct: total === 0 ? 0 : (row.summary.trades / total) * 100,
  }));

  return {
    tradeCount: total,
    foldCount: results.reduce((sum, result) => sum + result.folds.length, 0),
    openAtWindowEnd: trades.filter((trade) => !trade.closedInWindow).length,
    pooled: summarizeR(rValues),
    gate: evaluateGoLiveGate(rValues),
    monteCarlo: monteCarloRisk(rValues, { runs: monteCarloRuns, riskPercent }),
    byPair: results.map((result) => ({
      key: result.symbol,
      summary: summarizeR(result.outOfSampleTrades.map((trade) => trade.netR)),
      folds: result.folds.length,
    })),
    byExitReason,
    bySession: toRows(groupBy(trades, (trade) => sessionOf(trade.entryTime)), SESSIONS.map((session) => session.key)),
    byMonth: toRows(groupBy(trades, (trade) => trade.entryTime.slice(0, 7))),
    byDirection: toRows(groupBy(trades, (trade) => (trade.direction === "BUY" ? "Long" : "Short"))),
    // Per-setting results when one setting was tuned, to show sensitivity.
    sensitivity: (() => {
      const settings = results[0]?.sensitivity ?? [];
      if (settings.length < 2) return [];
      return settings.map((entry) => ({
        value: entry.value,
        summary: summarizeR(
          results.flatMap((result) =>
            (result.sensitivity.find((item) => item.value === entry.value)?.trades ?? []).map((trade) => trade.netR),
          ),
        ),
      }));
    })(),
    // The closed trades themselves (packed), for the prop challenge simulator.
    tradeLog: encodeTradeLog(trades),
  };
}
