import assert from "node:assert/strict";
import test from "node:test";
import { buildReport, sessionOf } from "../packages/shared/src/backtest/report.mjs";

function trade(entryTime, netR, extra = {}) {
  return {
    symbol: "EUR/USD",
    direction: "BUY",
    entryTime,
    exitTime: entryTime,
    exitReason: netR > 0 ? "Target" : "Stop",
    netR,
    setting: null,
    closedInWindow: true,
    ...extra,
  };
}

const eurusd = {
  symbol: "EUR/USD",
  folds: [{}, {}],
  sensitivity: [{ value: null, trades: [] }],
  outOfSampleTrades: [
    trade("2026-01-05T03:00:00.000Z", 2),
    trade("2026-01-06T08:00:00.000Z", -1),
    trade("2026-02-02T13:00:00.000Z", -1, { direction: "SELL" }),
    trade("2026-02-03T20:00:00.000Z", 0.5, { exitReason: "Rule exit" }),
  ],
};
const gbpusd = {
  symbol: "GBP/USD",
  folds: [{}],
  sensitivity: [{ value: null, trades: [] }],
  outOfSampleTrades: [
    trade("2026-01-07T09:00:00.000Z", -1),
    trade("2026-02-04T14:00:00.000Z", 2, { closedInWindow: false, exitReason: null }),
  ],
};

test("sessions are bucketed by UTC entry hour", () => {
  assert.equal(sessionOf("2026-01-05T00:00:00.000Z"), "Asia (00-07 UTC)");
  assert.equal(sessionOf("2026-01-05T06:59:00.000Z"), "Asia (00-07 UTC)");
  assert.equal(sessionOf("2026-01-05T07:00:00.000Z"), "London (07-12 UTC)");
  assert.equal(sessionOf("2026-01-05T12:00:00.000Z"), "London/New York (12-17 UTC)");
  assert.equal(sessionOf("2026-01-05T23:59:00.000Z"), "New York late (17-24 UTC)");
});

test("the report pools out-of-sample trades and breaks them down", () => {
  const report = buildReport([eurusd, gbpusd], { monteCarloRuns: 200 });
  assert.equal(report.tradeCount, 6);
  assert.equal(report.foldCount, 3);
  assert.equal(report.openAtWindowEnd, 1);
  assert.equal(report.pooled.trades, 6);
  assert.ok(Math.abs(report.pooled.avgR - 1.5 / 6) < 1e-12);
  assert.equal(report.gate.passed, false);
  assert.ok(report.monteCarlo);

  assert.deepEqual(report.byPair.map((row) => [row.key, row.summary.trades, row.folds]), [
    ["EUR/USD", 4, 2],
    ["GBP/USD", 2, 1],
  ]);
  assert.deepEqual(report.byDirection.map((row) => [row.key, row.summary.trades]), [["Long", 5], ["Short", 1]]);
  assert.deepEqual(report.byMonth.map((row) => [row.key, row.summary.trades]), [["2026-01", 3], ["2026-02", 3]]);

  const exits = Object.fromEntries(report.byExitReason.map((row) => [row.key, row.summary.trades]));
  assert.deepEqual(exits, { Stop: 3, Target: 1, "Rule exit": 1, "Open at window end": 1 });
  assert.ok(Math.abs(report.byExitReason.reduce((sum, row) => sum + row.sharePct, 0) - 100) < 1e-9);

  assert.deepEqual(
    report.bySession.map((row) => [row.key, row.summary.trades]),
    [
      ["Asia (00-07 UTC)", 1],
      ["London (07-12 UTC)", 2],
      ["London/New York (12-17 UTC)", 2],
      ["New York late (17-24 UTC)", 1],
    ],
  );
});

test("an empty result produces an empty, non-passing report", () => {
  const report = buildReport([{ symbol: "EUR/USD", folds: [], sensitivity: [], outOfSampleTrades: [] }]);
  assert.equal(report.tradeCount, 0);
  assert.equal(report.pooled.avgR, null);
  assert.equal(report.gate.passed, false);
  assert.equal(report.monteCarlo, null);
  assert.deepEqual(report.sensitivity, []);
});

test("sensitivity rows are pooled across pairs when a setting was tuned", () => {
  const tuned = (symbol, a, b) => ({
    symbol,
    folds: [{}],
    outOfSampleTrades: [],
    sensitivity: [
      { value: 1.5, trades: a.map((netR) => trade("2026-01-05T08:00:00.000Z", netR)) },
      { value: 2, trades: b.map((netR) => trade("2026-01-05T08:00:00.000Z", netR)) },
    ],
  });
  const report = buildReport([tuned("EUR/USD", [1, -1], [2]), tuned("GBP/USD", [1], [-1, 2])]);
  assert.deepEqual(report.sensitivity.map((row) => [row.value, row.summary.trades]), [[1.5, 3], [2, 3]]);
  assert.ok(Math.abs(report.sensitivity[1].summary.avgR - 1) < 1e-12);
});
