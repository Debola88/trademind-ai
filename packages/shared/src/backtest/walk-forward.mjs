// Rolling walk-forward validation for compiled strategy definitions.
//
// Default: nothing is tuned. Test windows of `testDays` tile forward through
// the history after the longest indicator warm-up, and only trades from those
// windows are reported, so every result comes from candles the rules were not
// shaped around.
//
// Optional tuning: pass `tune: { path, values }` to vary one setting (for
// example "stop.maxStopAtr"). For each fold every value is scored on the
// training window only, the best is chosen, and that value alone is run on the
// next unseen test window. Only test-window trades are reported.
import { assertValidStrategy, seriesWarmupCandles } from "../strategy-dsl/schema.mjs";
import { compileStrategy, defaultPipSize } from "../strategy-dsl/interpreter.mjs";
import { runStrategyBacktest } from "./engine.mjs";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TIMEFRAME_MS = {
  M15: 15 * 60 * 1000,
  H1: HOUR_MS,
  H4: 4 * HOUR_MS,
  D1: DAY_MS,
  W1: 7 * DAY_MS,
};

const timeOf = (candle) => Date.parse(candle.time);
const average = (values) =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

/** Returns a copy of `definition` with the value at a dotted path replaced. */
export function setDefinitionPath(definition, path, value) {
  const keys = String(path).split(".");
  if (keys.some((key) => key === "" || key === "__proto__" || key === "constructor" || key === "prototype")) {
    throw new Error(`Invalid setting path: ${path}`);
  }
  const clone = JSON.parse(JSON.stringify(definition));
  let cursor = clone;
  for (const key of keys.slice(0, -1)) {
    if (cursor[key] === null || typeof cursor[key] !== "object") {
      throw new Error(`Setting path ${path} does not exist in this strategy.`);
    }
    cursor = cursor[key];
  }
  cursor[keys.at(-1)] = value;
  return clone;
}

/** Longest history any series needs before it has a value, in milliseconds. */
export function warmupMillis(definition) {
  const candlesNeeded = seriesWarmupCandles(definition.series);
  let longest = 0;
  for (const [name, series] of Object.entries(definition.series)) {
    const frameMs = TIMEFRAME_MS[series.timeframe ?? definition.entryTimeframe];
    longest = Math.max(longest, candlesNeeded[name] * frameMs);
  }
  // ATR(14) on the entry timeframe is always needed for stop sizing.
  return Math.max(longest, 15 * TIMEFRAME_MS[definition.entryTimeframe]);
}

export function runWalkForward({
  definition: input,
  symbol,
  entryCandles,
  dailyCandles = [],
  costs,
  testDays = 60,
  trainDays = 180,
  tune = null,
  minTrainTrades = 10,
  startingBalance = 10_000,
  chargeFinancing = false,
  conversionRatesAt,
  marketCandles = {},
}) {
  if (!(testDays > 0) || (tune && !(trainDays > 0))) {
    throw new Error("Walk-forward windows must be positive.");
  }
  if (tune && (!Array.isArray(tune.values) || tune.values.length < 2)) {
    throw new Error("Tuning needs a setting path and at least two values to compare.");
  }
  const base = assertValidStrategy(input, { crossMarket: true });
  const candidates = tune
    ? tune.values.map((value) => ({ value, definition: setDefinitionPath(base, tune.path, value) }))
    : [{ value: null, definition: base }];
  const compiledList = candidates.map((candidate) => ({
    value: candidate.value,
    compiled: compileStrategy(candidate.definition),
  }));

  const result = {
    symbol,
    trainDays: tune ? trainDays : 0,
    testDays,
    tune: tune ? { path: tune.path, values: tune.values } : null,
    folds: [],
    outOfSampleTrades: [],
    sensitivity: candidates.map((candidate) => ({ value: candidate.value, trades: [] })),
  };
  if (!Array.isArray(entryCandles) || entryCandles.length < 30) return result;

  const entryMs = TIMEFRAME_MS[base.entryTimeframe];
  const pipSize = defaultPipSize(symbol);
  const prepared = compiledList.map(({ compiled }) =>
    compiled.prepare({ entryCandles, dailyCandles, pipSize, marketCandles }),
  );
  const run = (index, startMs, endMs) =>
    runStrategyBacktest({
      compiled: compiledList[index].compiled,
      prepared: prepared[index],
      symbol,
      entryCandles,
      startingBalance,
      spreadPips: costs.spreadPips,
      slippagePips: costs.slippagePips,
      commissionPerLotPerSideUsd: costs.commissionPerLotPerSideUsd,
      startMs,
      endMs,
      chargeFinancing,
      conversionRatesAt,
    });
  const toTrades = (backtest, setting) =>
    backtest.trades.map((trade) => ({
      symbol,
      direction: trade.direction,
      entryTime: trade.entryTime,
      exitTime: trade.exitTime,
      exitReason: trade.exitReason,
      netR: trade.netR,
      setting,
      closedInWindow: trade.result === "Closed",
    }));

  const dataStartMs = timeOf(entryCandles[0]);
  const dataEndMs = timeOf(entryCandles.at(-1)) + entryMs;
  const warmedUpMs = dataStartMs + warmupMillis(base);
  const firstTestStartMs = warmedUpMs + (tune ? trainDays * DAY_MS : 0);

  for (
    let testStartMs = firstTestStartMs;
    testStartMs + testDays * DAY_MS <= dataEndMs;
    testStartMs += testDays * DAY_MS
  ) {
    const testEndMs = testStartMs + testDays * DAY_MS;
    let chosenIndex = 0;
    let trainTrades = 0;
    let trainAvgR = null;

    if (tune) {
      const trainStartMs = testStartMs - trainDays * DAY_MS;
      const scores = compiledList.map((_, index) => {
        const trades = run(index, trainStartMs, testStartMs).trades;
        return { index, count: trades.length, avgR: average(trades.map((trade) => trade.netR)) };
      });
      // Choose on training data only. Too few training trades make any choice
      // noise, so fall back to the first value (the caller's default).
      const eligible = scores.filter((score) => score.count >= minTrainTrades && score.avgR !== null);
      const best = eligible.length === 0
        ? scores[0]
        : eligible.reduce((top, score) => (score.avgR > top.avgR ? score : top));
      chosenIndex = best.index;
      trainTrades = best.count;
      trainAvgR = best.avgR;
    }

    const testByCandidate = compiledList.map((_, index) => toTrades(run(index, testStartMs, testEndMs), compiledList[index].value));
    testByCandidate.forEach((trades, index) => result.sensitivity[index].trades.push(...trades));
    const chosenTrades = testByCandidate[chosenIndex];
    result.outOfSampleTrades.push(...chosenTrades);
    result.folds.push({
      testStart: new Date(testStartMs).toISOString(),
      testEnd: new Date(testEndMs).toISOString(),
      trainStart: tune ? new Date(testStartMs - trainDays * DAY_MS).toISOString() : null,
      chosen: compiledList[chosenIndex].value,
      trainTrades,
      trainAvgR,
      testTrades: chosenTrades.length,
      testAvgR: average(chosenTrades.map((trade) => trade.netR)),
    });
  }
  return result;
}
