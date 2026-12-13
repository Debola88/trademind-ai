import assert from "node:assert/strict";
import test from "node:test";
import { gridValues, stabilitySettings, stabilityVerdict, withSettings } from "../packages/shared/src/backtest/stability.mjs";
import { executionQuality, slippageOf } from "../packages/shared/src/execution/quality.mjs";
import { getProPreset as getPreset } from "../packages/shared/src/strategy-dsl/pro-presets.mjs";
import { portfolioStrategiesFlow } from "../apps/web/src/lib/server/portfolio-flows.ts";
import { executionQualityFlow } from "../apps/web/src/lib/server/execution-quality-flows.ts";

const rsi2 = getPreset("rsi2-index-pullback").definition;

test("stability map: finds the numbers worth varying, with readable labels", () => {
  const settings = stabilitySettings(rsi2);
  const paths = settings.map((setting) => setting.path);
  assert.ok(paths.includes("series.sma200.period"));
  assert.ok(paths.includes("series.rsi2.period"));
  assert.ok(paths.includes("entry.long.all.1.right"), "the RSI threshold (10)");
  assert.ok(paths.includes("stop.multiple"));
  assert.ok(paths.includes("timeStopCandles"));
  const threshold = settings.find((setting) => setting.path === "entry.long.all.1.right");
  assert.equal(threshold.value, 10);
  assert.match(threshold.label, /Buy rule: RSI 2 below/);
  assert.ok(!settings.some((setting) => setting.value === 0), "zero (structure > 0) is not varied");
});

test("stability map: five values around the current one; whole numbers stay whole; invalid combinations are refused", () => {
  assert.deepEqual(gridValues({ value: 10, whole: false }), [5, 7.5, 10, 12.5, 15]);
  assert.deepEqual(gridValues({ value: 200, whole: true }), [100, 150, 200, 250, 300]);
  assert.deepEqual(gridValues({ value: 2, whole: true }), [1, 2, 3], "duplicates removed");
  assert.deepEqual(gridValues({ value: 0.2, whole: false }), [0.1, 0.15, 0.2, 0.25, 0.3], "an IBS threshold");
  const changed = withSettings(rsi2, { path: "entry.long.all.1.right", value: 5 }, { path: "series.sma200.period", value: 150 });
  assert.equal(changed.entry.long.all[1].right, 5);
  assert.equal(changed.series.sma200.period, 150);
  assert.equal(rsi2.series.sma200.period, 200, "the original is not changed");
  assert.equal(withSettings(rsi2, { path: "series.rsi2.period", value: 1 }, { path: "stop.multiple", value: 3 }), null, "RSI length 1 is not valid");
});

test("stability verdicts: plateau, partly stable, lucky spike, no edge, not enough", () => {
  const grid = (fn) => {
    const cells = [];
    for (const a of [1, 2, 3, 4, 5]) for (const b of [1, 2, 3, 4, 5]) cells.push({ a, b, trades: 50, avgR: fn(a, b), winRatePct: 60 });
    return cells;
  };
  assert.equal(stabilityVerdict(grid(() => 0.1), { a: 3, b: 3 }).verdict, "plateau");
  assert.equal(stabilityVerdict(grid((a) => (a <= 3 ? 0.1 : -0.1)), { a: 3, b: 3 }).verdict, "mixed");
  assert.equal(stabilityVerdict(grid((a, b) => (a === 3 && b === 3 ? 0.3 : -0.05)), { a: 3, b: 3 }).verdict, "spike");
  assert.equal(stabilityVerdict(grid(() => -0.1), { a: 3, b: 3 }).verdict, "none");
  assert.equal(stabilityVerdict(grid(() => 0.1).map((cell) => ({ ...cell, trades: 3 })), { a: 3, b: 3 }).verdict, "unknown");
});

test("execution quality: slippage against the planned price, in pips and R, adverse is positive", () => {
  const base = { connectionId: "c1", account: "OANDA", symbol: "EUR/USD", stopLoss: 1.09, fillSeconds: 0.08, filledAt: "2026-12-01T10:00:00Z" };
  const buy = slippageOf({ ...base, direction: "BUY", plannedEntry: 1.1, fillPrice: 1.1002 });
  assert.ok(Math.abs(buy.pips - 2) < 1e-6, "paid 2 pips more to buy");
  assert.ok(Math.abs(buy.r - 0.02) < 1e-6, "2 pips of a 100-pip risk");
  const sell = slippageOf({ ...base, direction: "SELL", stopLoss: 1.11, plannedEntry: 1.1, fillPrice: 1.1001 });
  assert.ok(sell.pips < 0, "sold higher than planned: a better fill");
  assert.equal(slippageOf({ ...base, symbol: "NOPE", direction: "BUY", plannedEntry: 1.1, fillPrice: 1.1 }), null);
});

test("execution quality: accounts are compared once each has enough fills, with refused orders", () => {
  const fills = [];
  for (let i = 0; i < 12; i += 1) {
    fills.push({ connectionId: "a", account: "Broker A", symbol: "EUR/USD", direction: "BUY", plannedEntry: 1.1, fillPrice: 1.10001, stopLoss: 1.09, fillSeconds: 0.1, filledAt: `2026-12-0${(i % 9) + 1}T08:00:00Z` });
    fills.push({ connectionId: "b", account: "Broker B", symbol: "EUR/USD", direction: "BUY", plannedEntry: 1.1, fillPrice: 1.10004, stopLoss: 1.09, fillSeconds: 0.3, filledAt: `2026-12-0${(i % 9) + 1}T14:00:00Z` });
  }
  const outcomes = [{ connectionId: "b", account: "Broker B", state: "closed", count: 12 }, { connectionId: "b", account: "Broker B", state: "failed", count: 3 }];
  const report = executionQuality({ fills, outcomes });
  assert.equal(report.comparison.worst, "Broker B");
  assert.ok(Math.abs(report.comparison.extraR - 0.003) < 1e-6, "0.3 pip more slippage on a 100-pip risk is 0.003R");
  const b = report.accounts.find((account) => account.account === "Broker B");
  assert.equal(b.failed, 3);
  assert.equal(b.failedPct, 20);
  assert.deepEqual(report.hours.map((hour) => hour.hour), [8, 14]);
});

const free = { id: "u1", email: "f@x", role: "user", plan: "free" };
const pro = { ...free, plan: "pro" };

test("Portfolio Lab and the execution report are Pro features", async () => {
  const tested = async () => [{ strategyId: "s1" }];
  assert.equal((await portfolioStrategiesFlow(free, { tested })).status, 403);
  const ok = await portfolioStrategiesFlow(pro, { tested });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.strategies, [{ strategyId: "s1" }]);

  const deps = { fills: async () => [], outcomes: async () => [] };
  const locked = await executionQualityFlow(free, deps);
  assert.equal(locked.status, 403);
  assert.equal(locked.body.code, "PRO_FEATURE");
  assert.equal((await executionQualityFlow(pro, deps)).body.report.overall.fills, 0);
});

test("execution quality: an account whose every order was refused is still shown", () => {
  const report = executionQuality({ fills: [], outcomes: [{ connectionId: "x", account: "Broken broker", state: "failed", count: 4 }] });
  assert.equal(report.accounts.length, 1);
  assert.deepEqual([report.accounts[0].account, report.accounts[0].fills, report.accounts[0].failed, report.accounts[0].failedPct], ["Broken broker", 0, 4, 100]);
});
