import assert from "node:assert/strict";
import test from "node:test";
import { correlationMatrix, replayPortfolio, sizingAdvice } from "../packages/shared/src/portfolio/lab.mjs";

const DAY = 86_400_000;
const t0 = Date.parse("2026-01-05T00:00:00Z"); // a Monday
const trade = (day, length, r) => ({ entryMs: t0 + day * DAY, exitMs: t0 + (day + length) * DAY, r });

test("one account: risk is a share of the balance, limits skip trades, results compound", () => {
  const a = { id: "a", name: "A", trades: [trade(0, 1, 1), trade(2, 1, -1), trade(4, 1, 2)] };
  const result = replayPortfolio({ strategies: [a], riskPct: 1, startingBalance: 10_000 });
  // +1R, -1R, +2R at 1% of the balance at each entry.
  const expected = 10_000 * 1.01 * 0.99 * 1.02;
  assert.ok(Math.abs(result.endingBalance - expected) < 1e-6);
  assert.equal(result.tradesTaken, 3);
  assert.ok(Math.abs(result.maxDrawdownPct - 1) < 1e-9, "fell 1% from its peak once");

  // Two overlapping trades with a cap of 1: the second is skipped.
  const busy = { id: "b", name: "B", trades: [trade(0, 5, 1), trade(1, 1, 1)] };
  const capped = replayPortfolio({ strategies: [busy], riskPct: 1, maxOpenPerStrategy: 1 });
  assert.deepEqual([capped.tradesTaken, capped.tradesSkipped], [1, 1]);
  // An account-wide cap applies across strategies.
  const other = { id: "c", name: "C", trades: [trade(1, 1, 1)] };
  const total = replayPortfolio({ strategies: [busy, other], riskPct: 1, maxOpenPerStrategy: 2, maxOpenTotal: 1 });
  assert.equal(total.strategies.find((s) => s.id === "c").skipped, 1);
});

test("losses that land on the same day are found, and the worst day is measured", () => {
  const a = { id: "a", name: "A", trades: [trade(0, 1, -1), trade(3, 1, 1)] };
  const b = { id: "b", name: "B", trades: [trade(0, 1, -1), trade(5, 1, 1)] };
  const result = replayPortfolio({ strategies: [a, b], riskPct: 1 });
  assert.equal(result.lossClusters.count, 1);
  assert.deepEqual(result.lossClusters.worst[0].strategyIds.sort(), ["a", "b"]);
  assert.ok(result.worstDayPct < -1.9 && result.worstDayPct > -2.1, `two 1% losses together: ${result.worstDayPct}`);
  assert.ok(result.peakOpenRiskPct >= 2 - 1e-9, "both trades were open at once");
});

test("correlation: strategies that win and lose together score near +1, opposite ones near -1", () => {
  const same = [], opposite = [], a = [];
  for (let day = 0; day < 40; day += 1) {
    const r = day % 3 === 0 ? -1 : 1;
    a.push({ ...trade(day, 0, r), strategyId: "a" });
    same.push({ ...trade(day, 0, r), strategyId: "b" });
    opposite.push({ ...trade(day, 0, -r), strategyId: "c" });
  }
  const strategies = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const matrix = correlationMatrix(strategies, [...a, ...same, ...opposite], t0, t0 + 40 * DAY);
  assert.ok(matrix[0][1] > 0.99);
  assert.ok(matrix[0][2] < -0.99);
  assert.equal(matrix[1][1], 1);
});

test("sizing: more risk means bigger drawdowns; the advice keeps the chosen confidence", () => {
  // A modest edge: 60% of days +1R, 40% -1R.
  const trades = [];
  for (let day = 0; day < 300; day += 1) trades.push(trade(day, 0, day % 5 < 3 ? 1 : -1));
  const advice = sizingAdvice({ trades, maxDrawdownPct: 10, confidence: 0.95, paths: 400 });
  assert.ok(advice);
  const dd = advice.rows.map((row) => row.medianDrawdownPct);
  for (let i = 1; i < dd.length; i += 1) assert.ok(dd[i] >= dd[i - 1] - 1e-9, "drawdowns grow with risk");
  if (advice.recommended) assert.ok(advice.recommended.chanceWithinLimitPct >= 95);
  // A tiny drawdown limit cannot be met at any step.
  assert.equal(sizingAdvice({ trades, maxDrawdownPct: 0.1, paths: 200 }).recommended, null);
  // Too little history: no advice rather than a guess.
  assert.equal(sizingAdvice({ trades: trades.slice(0, 5), maxDrawdownPct: 10 }), null);
});

test("nothing to replay gives no result rather than zeros", () => {
  assert.equal(replayPortfolio({ strategies: [{ id: "a", name: "A", trades: [] }], riskPct: 1 }), null);
  assert.equal(replayPortfolio({ strategies: [{ id: "a", name: "A", trades: [trade(0, 1, 1)] }], riskPct: 0 }), null);
});
