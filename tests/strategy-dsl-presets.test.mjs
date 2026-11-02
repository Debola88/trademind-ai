import assert from "node:assert/strict";
import test from "node:test";
import { runWalkForward } from "../packages/shared/src/backtest/walk-forward.mjs";
import { runStrategyBacktest } from "../packages/shared/src/backtest/engine.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { getPreset, STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { buildEmaBreakoutSignal } from "../packages/shared/src/strategy/ema-breakout.mjs";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// 80 weeks of Sunday-to-Friday hourly candles built from layered cycles plus
// noise, so weekly and daily market structure both form. Daily candles are
// built from the same hourly candles so the two timeframes agree.
function marketData() {
  let state = 7;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const sunday = Date.UTC(2025, 0, 5);
  const hourly = [];
  let noise = 0;
  let previousClose = 1.1;
  for (let week = 0; week < 80; week += 1) {
    for (let day = 0; day < 6; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const dayFloat = week * 7 + day + hour / 24;
        const base =
          1.1 + 0.12 * Math.sin(dayFloat / 70) + 0.035 * Math.sin(dayFloat / 9) + 0.008 * Math.sin(dayFloat / 1.7);
        noise = noise * 0.92 + (random() - 0.5) * 0.0016;
        const open = previousClose;
        const close = base + noise;
        hourly.push({
          time: new Date(sunday + (week * 7 + day) * DAY + hour * HOUR).toISOString(),
          open,
          high: Math.max(open, close) + random() * 0.0004,
          low: Math.min(open, close) - random() * 0.0004,
          close,
        });
        previousClose = close;
      }
    }
  }
  const daily = [];
  for (let index = 0; index < hourly.length; index += 24) {
    const day = hourly.slice(index, index + 24);
    daily.push({
      time: day[0].time,
      open: day[0].open,
      high: Math.max(...day.map((candle) => candle.high)),
      low: Math.min(...day.map((candle) => candle.low)),
      close: day.at(-1).close,
    });
  }
  return { hourly, daily };
}

const { hourly, daily } = marketData();
const costs = { spreadPips: 0.4, slippagePips: 0.2, commissionPerLotPerSideUsd: 3.5 };

test("every preset is a valid, compilable strategy with a unique id", () => {
  assert.ok(STRATEGY_PRESETS.length >= 3);
  assert.equal(new Set(STRATEGY_PRESETS.map((preset) => preset.id)).size, STRATEGY_PRESETS.length);
  for (const preset of STRATEGY_PRESETS) {
    const result = validateStrategy(preset.definition);
    assert.equal(result.valid, true, `${preset.id}: ${JSON.stringify(result.errors)}`);
    assert.doesNotThrow(() => compileStrategy(preset.definition));
    assert.equal(getPreset(preset.id), preset);
  }
  assert.equal(getPreset("nope"), null);
});

test("preset results are honest: tested ones failed the gate, the template is untested", () => {
  for (const id of ["ema-breakout-swing", "ema-breakout-day"]) {
    const { historicalResult } = getPreset(id);
    assert.equal(historicalResult.tested, true);
    assert.equal(historicalResult.passedGate, false);
    assert.ok(historicalResult.avgR < 0);
    assert.ok(historicalResult.ciHighR < 0);
    assert.ok(historicalResult.outOfSampleTrades >= 100);
  }
  assert.deepEqual(getPreset("trend-pullback-simplified").historicalResult, { tested: false });
  assert.match(getPreset("trend-pullback-simplified").summary, /NOT the version tested/);
});

test("the swing EMA breakout preset matches the hand-coded strategy", () => {
  const prepared = compileStrategy(getPreset("ema-breakout-swing").definition).prepare({
    entryCandles: hourly,
    dailyCandles: daily,
  });
  let bothSignalled = 0;
  let sameDirection = 0;
  let onlyPreset = 0;
  let onlyHandCoded = 0;
  let worstStopDifference = 0;
  for (let index = 300; index < hourly.length; index += 1) {
    const close = prepared.seriesValue("close", index);
    const ema = prepared.seriesValue("ema50", index);
    const previousClose = prepared.seriesValue("close", index, 1);
    const previousEma = prepared.seriesValue("ema50", index, 1);
    if (ema === null || previousEma === null) continue;
    const crossed = (previousClose <= previousEma && close > ema) || (previousClose >= previousEma && close < ema);
    if (!crossed) continue;

    const closeMs = Date.parse(hourly[index].time) + HOUR;
    const handCoded = buildEmaBreakoutSignal({
      symbol: "EUR/USD",
      variant: "swing",
      dailyCandles: daily.filter((candle) => Date.parse(candle.time) + DAY <= closeMs),
      entryCandles: hourly.slice(Math.max(0, index - 249), index + 1),
    });
    const preset = prepared.entry(index);
    const handCodedDirection = handCoded.direction === "WAIT" ? null : handCoded.direction;
    if (preset && handCodedDirection) {
      bothSignalled += 1;
      if (preset.direction === handCodedDirection) sameDirection += 1;
      worstStopDifference = Math.max(
        worstStopDifference,
        Math.abs(handCoded.stopLoss - preset.stopLoss) / Math.abs(handCoded.stopLoss - hourly[index].close),
      );
    } else if (preset) {
      onlyPreset += 1;
    } else if (handCodedDirection) {
      onlyHandCoded += 1;
    }
  }
  // Not vacuous: plenty of real signals were compared.
  assert.ok(bothSignalled >= 50, `only ${bothSignalled} shared signals`);
  assert.equal(sameDirection, bothSignalled);
  assert.equal(onlyHandCoded, 0);
  // Wilder ATR (preset) vs simple-average ATR (hand-coded) shifts the 1.5 ATR
  // stop cap slightly, so a rare extra preset signal is expected.
  assert.ok(onlyPreset <= Math.ceil(bothSignalled * 0.05), `${onlyPreset} extra preset signals`);
  assert.ok(worstStopDifference < 0.05, `stops differ by ${worstStopDifference}`);
});

test("the simplified pullback template trades both directions with stops on the correct side", () => {
  const compiled = compileStrategy(getPreset("trend-pullback-simplified").definition);
  const prepared = compiled.prepare({ entryCandles: hourly, dailyCandles: daily });
  const signals = hourly.map((_, index) => prepared.entry(index)).filter(Boolean);
  assert.ok(signals.some((signal) => signal.direction === "BUY"), "no long signals");
  assert.ok(signals.some((signal) => signal.direction === "SELL"), "no short signals");
  for (const signal of signals) {
    if (signal.direction === "BUY") {
      assert.ok(signal.stopLoss < signal.entryReference && signal.takeProfit > signal.entryReference);
    } else {
      assert.ok(signal.stopLoss > signal.entryReference && signal.takeProfit < signal.entryReference);
    }
    assert.ok(signal.riskReward >= 1.5);
  }
  const backtest = runStrategyBacktest({
    compiled,
    prepared,
    symbol: "EUR/USD",
    entryCandles: hourly,
    ...costs,
  });
  assert.ok(backtest.totalTrades > 5);
  assert.ok(backtest.trades.every((trade) => Number.isFinite(trade.netR)));
});

test("presets run end to end through walk-forward without errors", () => {
  for (const id of ["ema-breakout-swing", "trend-pullback-simplified"]) {
    const result = runWalkForward({
      definition: getPreset(id).definition,
      symbol: "EUR/USD",
      entryCandles: hourly,
      dailyCandles: daily,
      costs,
      testDays: 60,
    });
    assert.ok(result.folds.length >= 1, `${id} produced no folds`);
    assert.ok(result.outOfSampleTrades.every((trade) => Number.isFinite(trade.netR)));
  }
});
