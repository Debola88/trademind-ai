import assert from "node:assert/strict";
import test from "node:test";
import { syntheticMarket } from "./fixtures/synthetic-market.mjs";
import { buildTrendPullbackSignal } from "../packages/shared/src/strategy/trend-pullback.mjs";
import { buildTrendTradingSignal } from "../packages/shared/src/strategy/trend-trading.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { getPreset } from "../packages/shared/src/strategy-dsl/presets.mjs";

// The official strategies exist twice: hand-coded (used by the platform's own
// forward test) and as editable presets in the rule format (what users copy
// and run). This checks the presets reproduce the originals' entries.
//
// Known, documented difference: the hand-coded Trend Pullback only signals
// when the nearest daily swing leaves at least 1.5R of room; the preset uses a
// flat 2R target, so it signals on some extra candles. Every original signal
// must still be matched, in the same direction, with practically the same stop.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const { hourly, daily } = syntheticMarket();

function compare(presetId, build) {
  const prepared = compileStrategy(getPreset(presetId).definition).prepare({ entryCandles: hourly, dailyCandles: daily, pipSize: 0.0001 });
  let original = 0;
  let matched = 0;
  const stopDifferences = [];
  for (let index = 5200; index < hourly.length; index += 3) {
    const closeMs = Date.parse(hourly[index].time) + HOUR;
    const closedDaily = daily.filter((candle) => Date.parse(candle.time) + DAY <= closeMs);
    const handCoded = build({
      symbol: "EUR/USD",
      dailyCandles: closedDaily,
      h1Candles: hourly.slice(Math.max(0, index - 499), index + 1),
      generatedAt: new Date(closeMs).toISOString(),
    });
    if (handCoded.direction === "WAIT") continue;
    original += 1;
    const preset = prepared.entry(index);
    if (preset && preset.direction === handCoded.direction) {
      matched += 1;
      stopDifferences.push(Math.abs(preset.stopLoss - handCoded.stopLoss) / 0.0001);
    }
  }
  stopDifferences.sort((a, b) => a - b);
  return { original, matched, medianStopPips: stopDifferences[Math.floor(stopDifferences.length / 2)] ?? Infinity };
}

test("the Trend Pullback preset reproduces every hand-coded signal", () => {
  const result = compare("official-trend-pullback", buildTrendPullbackSignal);
  assert.ok(result.original >= 30, `too few signals to compare (${result.original})`);
  assert.equal(result.matched, result.original);
  assert.ok(result.medianStopPips < 1, `stops differ by ${result.medianStopPips} pips`);
});

test("the Trend Trading preset reproduces nearly every hand-coded signal", () => {
  const result = compare("official-trend-trading", buildTrendTradingSignal);
  assert.ok(result.original >= 30, `too few signals to compare (${result.original})`);
  // Small differences in indicator seeding (RSI, stochastic) flip a few borderline candles.
  assert.ok(result.matched / result.original >= 0.9, `${result.matched} of ${result.original} matched`);
  assert.ok(result.medianStopPips < 1, `stops differ by ${result.medianStopPips} pips`);
});
