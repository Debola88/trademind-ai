import assert from "node:assert/strict";
import test from "node:test";
import { HEALTH_CURVE_POINTS, healthCurve, strategyHealth } from "../packages/shared/src/strategy-runner/health.mjs";

const tested = { avgR: 0.3, stdR: 1.2, ciLowR: 0.1 };
const paper = { mode: "paper" };

test("no light without trades to judge", () => {
  assert.equal(strategyHealth(tested, [1, 2], { mode: "signals" }).level, "signals");
  assert.equal(strategyHealth(null, [1, 2], paper).level, "untested");
  assert.equal(strategyHealth({ avgR: 0.3, stdR: 0 }, [1], paper).level, "untested");
  assert.equal(strategyHealth(tested, [], paper).level, "waiting");
  const early = strategyHealth(tested, Array(9).fill(-1), paper);
  assert.equal(early.level, "early");
  assert.match(early.reason, /9 of 10 trades/);
});

test("on track, watch and off track follow how far below the test it runs", () => {
  assert.equal(strategyHealth(tested, Array(12).fill(0.3), paper).level, "on_track");
  // z = -2.31: watch
  const watch = strategyHealth(tested, Array(12).fill(-0.5), paper);
  assert.equal(watch.level, "watch");
  assert.ok(watch.z < -2 && watch.z > -3);
  // z far below -3: off track
  assert.equal(strategyHealth(tested, Array(15).fill(-1), paper).level, "off_track");
  // After 30 trades an average under the test's 95% range is worth watching even when z is mild.
  const slow = strategyHealth(tested, Array(30).fill(0.05), paper);
  assert.equal(slow.level, "watch");
  assert.ok(Math.abs(slow.avgR - 0.05) < 1e-9);
  assert.equal(slow.testAvgR, 0.3);
  // Doing better than the test is fine.
  assert.equal(strategyHealth(tested, Array(30).fill(1), paper).level, "on_track");
});

test("the chart has the live total, the expected total and the likely range", () => {
  const points = healthCurve(tested, [1, -1, 2, -1]);
  assert.equal(points.length, 4);
  assert.deepEqual(points.map((point) => point.live), [1, 0, 2, 1]);
  assert.ok(Math.abs(points[3].expected - 1.2) < 1e-9);
  assert.ok(points[3].low < points[3].expected && points[3].high > points[3].expected);
  assert.deepEqual(healthCurve(null, [1]), []);
  // Long histories are thinned, and always end on the newest trade.
  const long = healthCurve(tested, Array(1000).fill(0.2));
  assert.ok(long.length <= HEALTH_CURVE_POINTS + 1);
  assert.equal(long[long.length - 1].n, 1000);
});

test("a strategy on the low side of normal says so instead of 'like the test'", () => {
  // z = (12 x -0.2 - 3.6) / (sqrt(12) x 1.2) = -1.44
  const low = strategyHealth(tested, Array(12).fill(-0.2), paper);
  assert.equal(low.level, "on_track");
  assert.match(low.reason, /Below the test so far, but within what bad luck can explain/);
});

test("a strategy that matches a test which lost money is not called on track", () => {
  const losing = { avgR: -0.07, stdR: 1, ciLowR: -0.2, ciHighR: 0.06 };
  const live = Array.from({ length: 20 }, (_, i) => (i % 2 ? 1 : -1.1));
  const result = strategyHealth(losing, live, { mode: "paper" });
  assert.equal(result.level, "losing_test");
  assert.match(result.reason, /test itself lost money/);
  // The same live results against a profitable test are still on track.
  assert.equal(strategyHealth({ avgR: 0.1, stdR: 1, ciLowR: -0.1, ciHighR: 0.3 }, live, { mode: "paper" }).level, "on_track");
});

test("trades closed by hand are reported apart and not counted against the test", () => {
  const test = { avgR: 0.3, stdR: 1, ciLowR: 0.1, ciHighR: 0.5 };
  const rules = [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3];
  const withManual = strategyHealth(test, rules, { mode: "broker" }, [1.5, 2]);
  assert.equal(withManual.trades, 10);
  assert.equal(withManual.manualTrades, 2);
  assert.equal(withManual.manualTotalR, 3.5);
  assert.match(withManual.reason, /2 other trades were closed by you or the kill switch \(\+3\.50R\)/);
  assert.equal(strategyHealth(test, rules, { mode: "broker" }).manualTrades, 0);
});
