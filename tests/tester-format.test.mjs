import assert from "node:assert/strict";
import test from "node:test";
import { cumulativeR, formatR } from "../apps/web/src/lib/tester/format.ts";

test("R values are formatted with a sign and two decimals", () => {
  assert.equal(formatR(0.234), "+0.23R");
  assert.equal(formatR(-1), "-1.00R");
  assert.equal(formatR(0), "+0.00R");
  assert.equal(formatR(null), "n/a");
  assert.equal(formatR(undefined), "n/a");
});

test("the running total orders trades across pairs by entry time", () => {
  const trade = (entryTime, netR) => ({ entryTime, netR });
  const curve = cumulativeR([
    { outOfSampleTrades: [trade("2026-01-03T00:00:00.000Z", -1), trade("2026-01-01T00:00:00.000Z", 2)] },
    { outOfSampleTrades: [trade("2026-01-02T00:00:00.000Z", -1)] },
  ]);
  assert.deepEqual(curve, [
    { trade: 1, time: "2026-01-01", total: 2 },
    { trade: 2, time: "2026-01-02", total: 1 },
    { trade: 3, time: "2026-01-03", total: 0 },
  ]);
  assert.deepEqual(cumulativeR([]), []);
});
