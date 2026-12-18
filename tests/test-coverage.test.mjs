import assert from "node:assert/strict";
import test from "node:test";
import { describeCoverage, testCoverage } from "../packages/shared/src/tester/coverage.mjs";

const byMarket = [
  { market: "XAU/USD", avgR: 0.2, trades: 80 },
  { market: "EUR/USD", avgR: -0.05, trades: 60 },
  { market: "XAG/USD", avgR: 0.1, trades: 12 },
];

test("a pass covers only the markets that were tested, and says which lost or were thin", () => {
  const coverage = testCoverage(byMarket, ["XAU/USD", "EUR/USD", "XAG/USD", "US500"]);
  assert.deepEqual(coverage.tested, ["XAU/USD", "EUR/USD", "XAG/USD"]);
  assert.deepEqual(coverage.untested, ["US500"]);
  assert.deepEqual(coverage.losing, ["EUR/USD"]);
  assert.deepEqual(coverage.thin, ["XAG/USD"]);
  const text = describeCoverage(coverage, { passed: true });
  assert.match(text, /US500 was not in the test/);
  assert.match(text, /EUR\/USD lost money in the test/);
  assert.match(text, /XAG\/USD had under 20 trades/);
});

test("a fully covered, profitable market set has nothing to warn about", () => {
  const coverage = testCoverage(byMarket, ["XAU/USD"]);
  assert.deepEqual([coverage.untested, coverage.losing, coverage.thin], [[], [], []]);
  assert.equal(describeCoverage(coverage, { passed: false }), "");
  assert.match(describeCoverage(coverage, { passed: true }), /covers every market/);
  assert.deepEqual(testCoverage(null, ["US500"]).untested, ["US500"]);
});
