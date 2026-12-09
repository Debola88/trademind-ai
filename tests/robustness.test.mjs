import assert from "node:assert/strict";
import test from "node:test";
import { halves, luckCheck, nearbySettings, normalQuantile, robustnessVerdict, withoutBestTrades } from "../packages/shared/src/backtest/robustness.mjs";
import { scaledCosts } from "../apps/web/src/lib/tester/run-test.ts";
import { PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

const DAY = 86_400_000;
/** Trades one a day with these R results, oldest first. */
const tradesOf = (rValues) => rValues.map((r, index) => ({ exitMs: Date.UTC(2025, 0, 1) + index * DAY, r }));
/** A steady edge: 45% winners at +1.6R, losers at -1R, mixed evenly. */
const steady = (count) => Array.from({ length: count }, (_, index) => (index % 20 < 9 ? 1.6 : -1));

test("normal quantiles match known values", () => {
  assert.ok(Math.abs(normalQuantile(0.975) - 1.959964) < 1e-5);
  assert.ok(Math.abs(normalQuantile(0.5)) < 1e-9);
  assert.ok(Math.abs(normalQuantile(0.025) + 1.959964) < 1e-5);
  assert.ok(Math.abs(normalQuantile(1 - 0.025 / 10) - 2.807034) < 1e-5);
  assert.throws(() => normalQuantile(1));
});

test("the single checks", () => {
  // 20 trades: removing the best 5% removes 1 trade.
  const best = withoutBestTrades([10, ...Array(19).fill(-0.2)]);
  assert.equal(best.removed, 1);
  assert.ok(Math.abs(best.avgR + 0.2) < 1e-9);
  assert.deepEqual(halves(tradesOf([1, 1, -1, -1])), { firstAvgR: 1, secondAvgR: -1 });
  assert.equal(halves(tradesOf([1, 1, 1])), null);
  // More versions tried raises the bar.
  const one = luckCheck(steady(200), 1);
  const many = luckCheck(steady(200), 40);
  assert.equal(one.t, many.t);
  assert.ok(many.required > one.required);
  assert.equal(nearbySettings([{ value: 1, summary: { trades: 10, avgR: 0.2 } }]), null);
  assert.deepEqual(nearbySettings([10, 20, 30].map((value, index) => ({ value, summary: { trades: 30, avgR: index === 1 ? -0.1 : 0.2 } }))), { tried: 3, positive: 2, share: 2 / 3 });
});

test("a steady edge holds up", () => {
  const result = robustnessVerdict({ trades: tradesOf(steady(400)), versionsTried: 1, stressedAvgR: 0.12 });
  assert.equal(result.verdict, "robust");
  assert.equal(result.reason, null);
  assert.deepEqual(result.checks.map((check) => check.id), ["luck", "best", "costs", "halves"]);
});

test("one failure is fragile; the luck check or two failures is likely overfit", () => {
  // Costs break it, everything else fine.
  const fragile = robustnessVerdict({ trades: tradesOf(steady(400)), versionsTried: 1, stressedAvgR: -0.02 });
  assert.equal(fragile.verdict, "fragile");
  assert.match(fragile.reason, /costs 50% higher/);

  // A result carried by a few huge winners, made in only one half, after 30 versions.
  const lucky = tradesOf([...Array(100).fill(-0.3), ...Array(95).fill(-0.2), 9, 9, 9, 9, 9]);
  const overfit = robustnessVerdict({ trades: lucky, versionsTried: 30, stressedAvgR: 0.05 });
  assert.equal(overfit.verdict, "overfit");
  assert.equal(overfit.checks.find((check) => check.id === "luck").passed, false);
  // The most important reason comes first: luck.
  assert.match(overfit.reason, /30 versions/);
});

test("too few trades cannot be judged", () => {
  assert.equal(robustnessVerdict({ trades: tradesOf([1]), versionsTried: 1, stressedAvgR: null }).verdict, "unknown");
});

test("costs can be raised by a capped factor", () => {
  const base = { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };
  const raised = scaledCosts(base, 1.5);
  assert.ok(Math.abs(raised.spreadPips - 0.6) < 1e-9 && Math.abs(raised.slippagePips - 0.3) < 1e-9 && raised.commissionPerLotPerSideUsd === 5.25);
  assert.deepEqual(scaledCosts(base), base);
  assert.deepEqual(scaledCosts(base, 0.1), base);
  assert.ok(Math.abs(scaledCosts(base, 50).spreadPips - 1.2) < 1e-9); // capped at 3x
});

test("the overfit check is a Pro feature", () => {
  assert.equal(PLAN_LIMITS.free.robustnessCheck, false);
  assert.equal(PLAN_LIMITS.pro.robustnessCheck, true);
});

test("a cost re-run with no trades fails the cost check instead of being skipped", () => {
  const result = robustnessVerdict({ trades: tradesOf(steady(400)), versionsTried: 1, stressedAvgR: null });
  const costs = result.checks.find((check) => check.id === "costs");
  assert.equal(costs.passed, false);
  assert.match(costs.detail, /took no trades/);
  assert.equal(result.verdict, "fragile");
  // Not run at all: no cost line.
  assert.equal(robustnessVerdict({ trades: tradesOf(steady(400)), versionsTried: 1 }).checks.some((check) => check.id === "costs"), false);
});
