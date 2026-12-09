import assert from "node:assert/strict";
import test from "node:test";
import { buildReport } from "../packages/shared/src/backtest/report.mjs";
import { reportFindings } from "../packages/shared/src/backtest/findings.mjs";
import { decodeTradeLog } from "../packages/shared/src/prop/simulate.mjs";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2025, 0, 6); // a Monday

/**
 * Builds a real report from made-up trades. Each trade: { hour (UTC entry), r, side?, holdHours?, day? }.
 * Trades are one weekday apart unless `day` says otherwise.
 */
function reportFrom(specs, { symbol = "EUR/USD" } = {}) {
  const trades = specs.map((spec, index) => {
    const weekdayIndex = spec.day ?? index;
    const dayMs = START + (Math.floor(weekdayIndex / 5) * 7 + (weekdayIndex % 5)) * DAY;
    const entry = dayMs + spec.hour * HOUR;
    return {
      symbol: spec.symbol ?? symbol,
      direction: spec.side ?? "BUY",
      entryTime: new Date(entry).toISOString(),
      exitTime: new Date(entry + (spec.holdHours ?? 6) * HOUR).toISOString(),
      exitReason: spec.r > 0 ? "Target" : "Stop",
      netR: spec.r,
      setting: null,
      closedInWindow: true,
    };
  });
  const bySymbol = new Map();
  for (const trade of trades) {
    if (!bySymbol.has(trade.symbol)) bySymbol.set(trade.symbol, []);
    bySymbol.get(trade.symbol).push(trade);
  }
  const results = [...bySymbol.entries()].map(([name, list]) => ({ symbol: name, folds: [{}], outOfSampleTrades: list, sensitivity: [] }));
  const report = buildReport(results, { monteCarloRuns: 200 });
  return { report, trades: decodeTradeLog(report.tradeLog) };
}

/** A pattern that makes money: 9 winners at +1.6R and 11 losers at -1R in every 20. */
const steadyR = (index) => (index % 20 < 9 ? 1.6 : -1);
const ids = (findings) => findings.map((finding) => finding.id);

test("a losing session is called out when the gap is real", () => {
  // 200 trades: the Asia session (03:00 UTC) loses steadily, London (09:00) makes money.
  // (London wins 3 trades in 5 at +1R: +0.2R a trade, so the strategy makes money overall.)
  const specs = Array.from({ length: 200 }, (_, index) => (index % 4 === 0 ? { hour: 3, r: index % 8 === 0 ? 0.4 : -1 } : { hour: 9, r: index % 5 < 3 ? 1 : -1 }));
  const { report, trades } = reportFrom(specs);
  const findings = reportFindings(report, trades);
  const asia = findings.find((finding) => finding.id === "session:Asia (00-07 UTC)");
  assert.ok(asia, ids(findings).join(", "));
  assert.equal(asia.tone, "warn");
  assert.match(asia.title, /Trades entered in the Asia session lose money/);
  assert.match(asia.detail, /50 trades/);
});

test("a small or noisy weak group is not called out", () => {
  // Only 10 Asia trades: below the minimum group size.
  const specs = Array.from({ length: 200 }, (_, index) => (index < 10 ? { hour: 3, r: -1 } : { hour: 9, r: steadyR(index) }));
  const { report, trades } = reportFrom(specs);
  assert.ok(!ids(reportFindings(report, trades)).some((id) => id.startsWith("session:")));
});

test("buy and sell sides, weekdays and markets", () => {
  const sides = Array.from({ length: 200 }, (_, index) => (index % 2 ? { hour: 9, r: index % 6 === 1 ? 0.5 : -1, side: "SELL" } : { hour: 9, r: index % 20 < 12 ? 1.6 : -1 }));
  const sideFindings = reportFindings(...Object.values(reportFrom(sides)));
  assert.ok(sideFindings.some((finding) => finding.id === "direction:Short" && /Sell trades lose money/.test(finding.title)), ids(sideFindings).join(", "));

  // Fridays (every 5th trading day) lose.
  const fridays = Array.from({ length: 200 }, (_, index) => ({ hour: 9, r: index % 5 === 4 ? (index % 10 === 4 ? 0.3 : -1) : steadyR(index) }));
  const weekdayFindings = reportFindings(...Object.values(reportFrom(fridays)));
  assert.ok(weekdayFindings.some((finding) => finding.id === "weekday:Friday"), ids(weekdayFindings).join(", "));

  const markets = Array.from({ length: 200 }, (_, index) => (index % 3 === 0 ? { hour: 9, r: index % 6 === 0 ? 0.4 : -1, symbol: "GBP/USD" } : { hour: 9, r: steadyR(index) }));
  const marketFindings = reportFindings(...Object.values(reportFrom(markets)));
  assert.ok(marketFindings.some((finding) => finding.id === "pair:GBP/USD"), ids(marketFindings).join(", "));
});

test("too few trades, one big month, streaks and quick stops", () => {
  const few = reportFindings(...Object.values(reportFrom(Array.from({ length: 40 }, (_, index) => ({ hour: 9, r: steadyR(index) })))));
  assert.equal(few[0].id, "sample");

  // Small losses for months, then one huge month.
  const specs = Array.from({ length: 150 }, (_, index) => ({ hour: 9, r: index >= 140 ? 6 : index % 3 === 0 ? 0.5 : -0.3, day: index }));
  const month = reportFindings(...Object.values(reportFrom(specs)));
  assert.ok(month.some((finding) => finding.id === "month" && /came from 2025-/.test(finding.detail)), ids(month).join(", "));

  // Losers close within an hour, winners run a day. (The 9-win / 11-loss pattern has runs of 11 losses.)
  const timed = Array.from({ length: 120 }, (_, index) => {
    const r = index < 6 ? -1 : steadyR(index);
    return { hour: 9, r, holdHours: r > 0 ? 24 : 0.5 };
  });
  const timing = reportFindings(...Object.values(reportFrom(timed)));
  assert.ok(timing.some((finding) => finding.id === "quick-stops" && /within 30 minutes/.test(finding.detail)), ids(timing).join(", "));
  assert.ok(timing.some((finding) => finding.id === "streak" && /11 losses in a row/.test(finding.title) && /−11%/.test(finding.detail)), ids(timing).join(", "));
});

test("a clean result says so; warnings always come before notes", () => {
  const { report, trades } = reportFrom(Array.from({ length: 300 }, (_, index) => ({ hour: index % 2 ? 9 : 14, r: steadyR(index), day: index })));
  const findings = reportFindings(report, trades);
  const firstInfo = findings.findIndex((finding) => finding.tone !== "warn");
  const lastWarn = findings.map((finding) => finding.tone).lastIndexOf("warn");
  assert.ok(lastWarn < firstInfo || lastWarn === -1);
  if (report.gate.passed && lastWarn === -1) assert.equal(findings[0].id, "clean");
  // Old reports without a trade log still get findings from the report itself.
  assert.ok(reportFindings(report, []).length > 0);
  // A report with no trades has nothing to say.
  assert.deepEqual(reportFindings({ ...report, pooled: { ...report.pooled, trades: 0, avgR: null } }), []);
});

test("weekday findings use only the logged trades when a long test kept just its newest ones", () => {
  // Fridays lose in the log; the full report (made of different, older trades) is ignored for this.
  const fridays = Array.from({ length: 200 }, (_, index) => ({ hour: 9, r: index % 5 === 4 ? (index % 10 === 4 ? 0.3 : -1) : steadyR(index) }));
  const { trades } = reportFrom(fridays);
  const other = reportFrom(Array.from({ length: 400 }, (_, index) => ({ hour: 9, r: index % 5 < 3 ? 2 : -1 }))).report;
  const findings = reportFindings(other, trades);
  const friday = findings.find((finding) => finding.id === "weekday:Friday");
  assert.ok(friday, ids(findings).join(", "));
  // "the other trades" is worked out from the 200 logged trades, not the 400 in the report.
  assert.match(friday.detail, /over 40 trades/);
});
