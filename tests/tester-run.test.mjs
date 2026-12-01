import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_COSTS,
  runStrategyTest,
  TestCancelledError,
} from "../apps/web/src/lib/tester/run-test.ts";
import { getPreset } from "../packages/shared/src/strategy-dsl/presets.mjs";
import { syntheticMarket } from "./fixtures/synthetic-market.mjs";

const { hourly, daily } = syntheticMarket();
const definition = getPreset("ema-breakout-swing").definition;

function loader(calls = []) {
  return async (symbol, timeframe) => {
    calls.push(`${symbol}|${timeframe}`);
    return timeframe === "D1" ? daily : hourly;
  };
}

test("a test loads entry and daily candles for each pair and returns a report", async () => {
  const calls = [];
  const progress = [];
  const { report, results } = await runStrategyTest({
    request: { definition, pairs: ["EUR/USD", "GBP/USD"], testDays: 60 },
    loadCandles: loader(calls),
    onProgress: (item) => progress.push(`${item.stage}:${item.pair ?? "-"}:${item.done}/${item.total}`),
  });

  assert.deepEqual(calls.sort(), ["EUR/USD|D1", "EUR/USD|H1", "GBP/USD|D1", "GBP/USD|H1"]);
  assert.deepEqual(progress, [
    "loading:EUR/USD:0/2",
    "testing:EUR/USD:0/2",
    "loading:GBP/USD:1/2",
    "testing:GBP/USD:1/2",
    "reporting:-:2/2",
  ]);
  assert.deepEqual(results.map((result) => result.symbol), ["EUR/USD", "GBP/USD"]);
  assert.equal(report.byPair.length, 2);
  assert.ok(report.tradeCount > 0);
  assert.equal(report.pooled.trades, report.tradeCount);
});

test("costs default to the standard forward-test costs and can be overridden", async () => {
  assert.deepEqual(DEFAULT_COSTS, { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 });
  const run = (costs) =>
    runStrategyTest({
      request: { definition, pairs: ["EUR/USD"], costs },
      loadCandles: loader(),
    });
  const standard = await run(undefined);
  const free = await run({ spreadPips: 0, slippagePips: 0, commissionPerLotPerSideUsd: 0 });
  assert.equal(standard.report.tradeCount, free.report.tradeCount);
  assert.ok(free.report.pooled.avgR > standard.report.pooled.avgR);
});

test("the same inputs always give the same report", async () => {
  const run = () =>
    runStrategyTest({ request: { definition, pairs: ["EUR/USD"] }, loadCandles: loader() });
  const first = await run();
  const second = await run();
  assert.deepEqual(first.report.pooled, second.report.pooled);
});

test("invalid requests are rejected before any data is loaded", async () => {
  const calls = [];
  const attempt = (request) => runStrategyTest({ request, loadCandles: loader(calls) });
  await assert.rejects(attempt({ definition: {}, pairs: ["EUR/USD"] }), /Invalid strategy definition/);
  await assert.rejects(attempt({ definition, pairs: [] }), /at least one pair/);
  await assert.rejects(attempt({ definition, pairs: ["EUR/USD", "EUR/USD"] }), /each only once/);
  await assert.rejects(attempt({ definition, pairs: ["EUR/CHF"] }), /Unsupported market/);
  await assert.rejects(attempt({ definition, pairs: ["EUR/USD"], testDays: 1 }), /between 7 and 365/);
  assert.deepEqual(calls, []);
});

test("a cancelled test stops before finishing", async () => {
  const controller = new AbortController();
  const outcome = runStrategyTest({
    request: { definition, pairs: ["EUR/USD", "GBP/USD"] },
    loadCandles: loader(),
    signal: controller.signal,
    onProgress: (progress) => {
      if (progress.stage === "testing") controller.abort();
    },
  });
  await assert.rejects(outcome, (error) => error instanceof TestCancelledError && error.name === "AbortError");

  const alreadyCancelled = new AbortController();
  alreadyCancelled.abort();
  const calls = [];
  await assert.rejects(
    runStrategyTest({
      request: { definition, pairs: ["EUR/USD"] },
      loadCandles: loader(calls),
      signal: alreadyCancelled.signal,
    }),
    TestCancelledError,
  );
  assert.deepEqual(calls, []);
});

test("a plan refusal from the data endpoint reaches the caller unchanged", async () => {
  await assert.rejects(
    runStrategyTest({
      request: { definition, pairs: ["GBP/USD"] },
      loadCandles: async () => {
        throw new Error("Your plan does not include GBP/USD. Included pairs: EUR/USD.");
      },
    }),
    /Your plan does not include GBP\/USD/,
  );
});
