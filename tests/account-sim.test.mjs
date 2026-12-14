import assert from "node:assert/strict";
import test from "node:test";
import { accountSimulation } from "../packages/shared/src/tester/account-sim.mjs";

const DAY = 86_400_000;
const start = Date.parse("2026-01-01T00:00:00Z");
// 120 trades over six months, 20 a month: 12 wins of +1.5R, 8 losses of -1R in every month.
const trades = Array.from({ length: 120 }, (_, i) => {
  const month = Math.floor(i / 20);
  const inMonth = i % 20;
  const entryMs = start + month * 30 * DAY + inMonth * DAY;
  return { entryMs, exitMs: entryMs + DAY / 2, r: inMonth < 12 ? 1.5 : -1 };
});

test("too few trades or a bad input gives nothing rather than a guess", () => {
  assert.equal(accountSimulation({ trades: trades.slice(0, 5), balance: 1000, riskPercent: 1 }), null);
  assert.equal(accountSimulation({ trades, balance: 0, riskPercent: 1 }), null);
  assert.equal(accountSimulation({ trades, balance: 1000, riskPercent: 0 }), null);
});

test("the actual months are replayed at the chosen size, in money", () => {
  const sim = accountSimulation({ trades, balance: 10_000, riskPercent: 1 });
  // Each month: +1.5% x 12 and -1% x 8, compounding: positive, so even the worst actual month is a gain.
  assert.ok(sim.worstActualMonthPct > 5 && sim.worstActualMonthPct < 12, String(sim.worstActualMonthPct));
  assert.equal(sim.worstActualMonthMoney, Math.round((10_000 * sim.worstActualMonthPct) / 100));
  assert.equal(sim.tradesPerMonth, 20);
  assert.equal(sim.monthsTested, 6);
});

test("bigger risk means bigger swings and a higher chance of a deep drawdown", () => {
  const small = accountSimulation({ trades, balance: 10_000, riskPercent: 0.5 });
  const big = accountSimulation({ trades, balance: 10_000, riskPercent: 5 });
  assert.ok(big.typicalDrawdownPct > small.typicalDrawdownPct);
  assert.ok(big.chanceHitDrawdownLimitPct >= small.chanceHitDrawdownLimitPct);
  assert.ok(big.yearGood > big.yearBad);
});

test("a losing set of trades says so", () => {
  const losing = trades.map((t, i) => ({ ...t, r: i % 5 === 0 ? 1 : -1 })); // wins 20%, loses 80%
  const sim = accountSimulation({ trades: losing, balance: 10_000, riskPercent: 2 });
  assert.ok(sim.worstActualMonthPct < 0);
  assert.ok(sim.chanceDownAfterYearPct > 90);
  assert.ok(sim.yearMedian < 10_000);
});

test("it is repeatable for the same inputs", () => {
  assert.deepEqual(accountSimulation({ trades, balance: 5000, riskPercent: 1 }), accountSimulation({ trades, balance: 5000, riskPercent: 1 }));
});
