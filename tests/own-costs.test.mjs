import assert from "node:assert/strict";
import test from "node:test";
import { MIN_FILLS_FOR_OWN_COSTS, measuredCosts, trimmedMean } from "../packages/shared/src/execution/costs.mjs";
import { runStrategyTest, ownSlippage } from "../apps/web/src/lib/tester/run-test.ts";

// EUR/USD pip = 0.0001. A BUY filled 0.6 pip above plan costs 0.6 pip.
const fill = (pipsWorse, extra = {}) => ({
  connectionId: "c1", account: "A", symbol: "EUR/USD", direction: "BUY",
  plannedEntry: 1.1, fillPrice: 1.1 + pipsWorse * 0.0001, stopLoss: 1.095, fillSeconds: 1, filledAt: "2026-01-01T10:00:00Z", ...extra,
});

test("a market needs enough fills before its own costs are used", () => {
  const few = Array.from({ length: MIN_FILLS_FOR_OWN_COSTS - 1 }, () => fill(0.6));
  assert.deepEqual(measuredCosts(few), []);
  const enough = Array.from({ length: MIN_FILLS_FOR_OWN_COSTS }, () => fill(0.6));
  const [market] = measuredCosts(enough);
  assert.equal(market.symbol, "EUR/USD");
  assert.equal(market.fills, MIN_FILLS_FOR_OWN_COSTS);
  assert.ok(Math.abs(market.measuredPips - 0.6) < 1e-6);
  assert.ok(Math.abs(market.slippagePips - 0.6) < 1e-6);
});

test("better-than-planned fills never make the tester assume free fills, and a freak stretch is capped", () => {
  const lucky = Array.from({ length: 12 }, () => fill(-0.5));
  assert.equal(measuredCosts(lucky)[0].slippagePips, 0);
  const awful = Array.from({ length: 12 }, () => fill(40));
  const defaultSlip = measuredCosts(awful)[0].defaultSlippagePips;
  assert.equal(measuredCosts(awful)[0].slippagePips, defaultSlip * 10);
});

test("one freak fill does not move the average once there are enough fills", () => {
  const values = [...Array.from({ length: 24 }, () => 0.5), 50];
  assert.ok(trimmedMean(values) < 0.6);
  assert.equal(trimmedMean([]), null);
});

test("a SELL is measured in the direction that hurts", () => {
  const sells = Array.from({ length: 10 }, () => fill(0, { direction: "SELL", fillPrice: 1.1 - 0.0003 }));
  assert.ok(Math.abs(measuredCosts(sells)[0].measuredPips - 3) < 1e-6);
});

test("measured slippage replaces only the slippage, and only when it is a real number", () => {
  const costs = { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };
  assert.deepEqual(ownSlippage(costs, 0.9), { spreadPips: 0.4, slippagePips: 0.9, commissionPerLotPerSideUsd: 3.5 });
  assert.equal(ownSlippage(costs, undefined), costs);
  assert.equal(ownSlippage(costs, Number.NaN), costs);
  assert.equal(ownSlippage(costs, -1), costs);
});
