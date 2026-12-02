import assert from "node:assert/strict";
import test from "node:test";
import { FORWARD_TEST_TARGET_TRADES, forwardTestReport } from "../packages/shared/src/strategy-runner/forward-report.mjs";

const tested = { trades: 120, avgR: 0.3, stdR: 1.2, ciLowR: 0.08, ciHighR: 0.52, winRatePct: 45, profitFactor: 1.5 };
const repeat = (values, times) => Array.from({ length: times }, (_, index) => values[index % values.length]);

test("untested rules and no trades say so plainly", () => {
  assert.match(forwardTestReport(null, [1, -1]).verdict, /not been tested/);
  assert.equal(forwardTestReport(null, []).backtest, null);
  const empty = forwardTestReport(tested, []);
  assert.match(empty.verdict, /No closed trades yet/);
  assert.equal(empty.progress, 0);
});

test("under 30 trades it reports progress, not a judgement", () => {
  const early = forwardTestReport(tested, repeat([2, -1, -1], 12));
  assert.match(early.verdict, /Not enough trades yet \(12 of 30\)/);
  assert.equal(early.tone, "neutral");
  assert.equal(early.progress, 12 / FORWARD_TEST_TARGET_TRADES);
  assert.equal(early.live.trades, 12);
});

test("with enough trades it compares with the test's range", () => {
  const inLine = forwardTestReport(tested, repeat([2, -1, -1, 1.2], 40));
  assert.match(inLine.verdict, /In line with the test/);
  assert.equal(inLine.tone, "positive");

  const below = forwardTestReport(tested, repeat([1, -1, -1, 0.9], 40));
  assert.match(below.verdict, /Below the range/);
  assert.equal(below.tone, "negative");

  const above = forwardTestReport(tested, repeat([3, -1], 40));
  assert.match(above.verdict, /Above the range/);
});

test("a collapse beyond bad luck is called out even before 30 trades", () => {
  const drifted = forwardTestReport(tested, repeat([-1], 20));
  assert.match(drifted.verdict, /Well below what the test predicted/);
  assert.equal(drifted.tone, "negative");
});
