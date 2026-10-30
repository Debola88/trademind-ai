import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSignalOutcomeR,
  wilsonInterval,
} from "../apps/api/src/lib/signal-log-store.ts";

test("signal outcome R subtracts modeled costs for long and short setups", () => {
  assert.equal(
    calculateSignalOutcomeR({
      direction: "BUY",
      entry: 1.1,
      stop: 1.09,
      exit: 1.12,
      costPips: 1.2,
      symbol: "EUR/USD",
    }),
    1.988,
  );
  assert.equal(
    calculateSignalOutcomeR({
      direction: "SELL",
      entry: 150,
      stop: 151,
      exit: 148,
      costPips: 1,
      symbol: "USD/JPY",
    }),
    1.99,
  );
});

test("signal outcome R rejects invalid initial risk or costs", () => {
  assert.throws(
    () =>
      calculateSignalOutcomeR({
        direction: "BUY",
        entry: 1.1,
        stop: 1.1,
        exit: 1.12,
        costPips: 1,
        symbol: "EUR/USD",
      }),
    /risk and costs must be valid/i,
  );
  assert.throws(
    () =>
      calculateSignalOutcomeR({
        direction: "SELL",
        entry: 1.1,
        stop: 1.11,
        exit: 1.09,
        costPips: -1,
        symbol: "EUR/USD",
      }),
    /risk and costs must be valid/i,
  );
});

test("Wilson intervals remain bounded and widen for small samples", () => {
  const small = wilsonInterval(25, 62);
  const large = wilsonInterval(250, 620);
  assert.ok(small);
  assert.ok(large);
  assert.ok(small.lowerPct >= 0);
  assert.ok(small.upperPct <= 100);
  assert.ok(small.upperPct - small.lowerPct > large.upperPct - large.lowerPct);
  assert.equal(wilsonInterval(0, 0), null);
});
