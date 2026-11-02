import assert from "node:assert/strict";
import test from "node:test";
import {
  atrSeries,
  bollingerSeries,
  computeSeries,
  emaSeries,
  macdSeries,
  patternSeries,
  rsiSeries,
  smaSeries,
  structureTrendSeries,
  swingSeries,
} from "../packages/shared/src/strategy-dsl/indicators.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { emaStrict } from "../packages/shared/src/strategy/ema-breakout.mjs";
import { analyzeMarketStructure } from "../packages/shared/src/strategy/top-down-structure.mjs";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function candlesFrom(closes, startMs, durationMs, wick = 0.0005) {
  return closes.map((close, index) => {
    const open = index === 0 ? close : closes[index - 1];
    return {
      time: new Date(startMs + index * durationMs).toISOString(),
      open,
      high: Math.max(open, close) + wick,
      low: Math.min(open, close) - wick,
      close,
    };
  });
}

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test("SMA and EMA match hand calculations and the existing strict EMA", () => {
  assert.deepEqual(smaSeries([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  const values = Array.from({ length: 60 }, (_, index) => 1 + Math.sin(index / 5));
  const mine = emaSeries(values, 20);
  const reference = emaStrict(values, 20);
  mine.forEach((value, index) => {
    if (reference[index] === null) assert.equal(value, null);
    else near(value, reference[index]);
  });
});

test("Wilder ATR equals the range for constant-range candles and starts at the period", () => {
  const candles = candlesFrom(Array(40).fill(1.1), Date.UTC(2026, 0, 1), HOUR, 0.0005);
  const atr = atrSeries(candles, 14);
  assert.equal(atr[12], null);
  near(atr[13], 0.001);
  near(atr[39], 0.001);
});

test("RSI is 100 in a pure rally, 0 in a pure decline, and near 50 in a zig-zag", () => {
  const up = candlesFrom(Array.from({ length: 30 }, (_, index) => 1 + index * 0.01), 0, HOUR);
  const down = candlesFrom(Array.from({ length: 30 }, (_, index) => 2 - index * 0.01), 0, HOUR);
  const zig = candlesFrom(Array.from({ length: 60 }, (_, index) => 1 + (index % 2) * 0.01), 0, HOUR);
  assert.equal(rsiSeries(up, 14)[13], null);
  assert.equal(rsiSeries(up, 14)[29], 100);
  assert.equal(rsiSeries(down, 14)[29], 0);
  assert.ok(Math.abs(rsiSeries(zig, 14)[59] - 50) < 5);
});

test("MACD histogram is the line minus its signal, and Bollinger bands collapse on flat prices", () => {
  const candles = candlesFrom(Array.from({ length: 80 }, (_, index) => 1 + Math.sin(index / 6) * 0.05), 0, HOUR);
  const params = { fast: 12, slow: 26, signal: 9 };
  const line = macdSeries(candles, { ...params, output: "line" });
  const signal = macdSeries(candles, { ...params, output: "signal" });
  const histogram = macdSeries(candles, { ...params, output: "histogram" });
  assert.equal(line[24], null);
  near(histogram[79], line[79] - signal[79]);

  const flat = candlesFrom(Array(30).fill(1.2), 0, HOUR);
  const upper = bollingerSeries(flat, { period: 20, stdDev: 2, output: "upper" });
  const lower = bollingerSeries(flat, { period: 20, stdDev: 2, output: "lower" });
  near(upper[29], 1.2);
  near(lower[29], 1.2);
});

test("swing points appear only after enough later candles have closed", () => {
  const closes = [1.0, 1.1, 1.3, 1.1, 1.0, 1.05, 1.1];
  const candles = candlesFrom(closes, 0, HOUR, 0);
  const swing = swingSeries(candles, { kind: "high", strength: 2, basis: "body" });
  // The peak is candle 2, but it is only confirmed two candles later.
  assert.equal(swing[3], null);
  assert.equal(swing[4], 1.3);
  assert.equal(swing[6], 1.3);
});

test("structure trend is causal and its last value matches the existing analysis", () => {
  const closes = [10, 11, 12, 13, 14, 13, 12, 11, 12, 13, 14, 15, 16, 15, 14, 13, 14, 15, 16, 17, 18];
  const candles = candlesFrom(closes, 0, DAY, 0.1);
  const series = structureTrendSeries(candles, 2);
  assert.equal(series.at(-1), 1);
  assert.equal(analyzeMarketStructure(candles, 2).trend, "BULLISH");
  for (let cut = 5; cut < candles.length; cut += 3) {
    assert.deepEqual(structureTrendSeries(candles.slice(0, cut), 2), series.slice(0, cut));
  }
});

test("engulfing, doji and pin bar patterns are detected", () => {
  const candles = [
    { time: "t0", open: 1.1, high: 1.101, low: 1.098, close: 1.099 },
    { time: "t1", open: 1.0985, high: 1.103, low: 1.0975, close: 1.1015 },
    { time: "t2", open: 1.1, high: 1.1021, low: 1.0979, close: 1.1001 },
    { time: "t3", open: 1.1, high: 1.1005, low: 1.09, close: 1.0999 },
  ];
  assert.deepEqual(patternSeries(candles, { pattern: "engulfing", direction: "bullish" }), [0, 1, 0, 0]);
  assert.equal(patternSeries(candles, { pattern: "doji", direction: "bullish" })[2], 1);
  assert.equal(patternSeries(candles, { pattern: "pin_bar", direction: "bullish" })[3], 1);
  assert.equal(patternSeries(candles, { pattern: "pin_bar", direction: "bearish" })[3], 0);
  assert.equal(computeSeries({ type: "price", field: "close" }, candles)[1], 1.1015);
});

// --- interpreter ---

function hourlyDefinition(overrides = {}) {
  return {
    meta: { name: "Test" },
    entryTimeframe: "H1",
    series: {
      close: { type: "price", field: "close" },
      ema10: { type: "ema", period: 10 },
    },
    entry: { long: { op: "crossesAbove", left: "close", right: "ema10" } },
    stop: { type: "signalCandle", bufferAtr: 0.5 },
    target: { type: "rr", r: 2 },
    ...overrides,
  };
}

// Falls, then rallies through the EMA at a known candle.
function crossingCandles() {
  const closes = [
    ...Array.from({ length: 30 }, (_, index) => 1.2 - index * 0.001),
    ...Array.from({ length: 12 }, (_, index) => 1.171 + index * 0.003),
  ];
  return candlesFrom(closes, Date.UTC(2026, 0, 5), HOUR);
}

test("compileStrategy rejects invalid definitions with a readable message", () => {
  assert.throws(() => compileStrategy({}), /Invalid strategy definition/);
  assert.throws(() => compileStrategy(hourlyDefinition({ stop: { type: "magic" } })), /stop\.type/);
});

test("a long entry fires on the crossing candle with stop and target built from its close", () => {
  const candles = crossingCandles();
  const prepared = compileStrategy(hourlyDefinition()).prepare({ entryCandles: candles });
  const signals = candles.map((_, index) => prepared.entry(index)).filter(Boolean);
  assert.ok(signals.length >= 1);
  const signal = signals[0];
  const candle = candles[signal.signalIndex];
  assert.equal(signal.direction, "BUY");
  assert.equal(signal.entryReference, candle.close);
  assert.ok(signal.stopLoss < candle.low);
  near(signal.takeProfit - candle.close, 2 * (candle.close - signal.stopLoss), 1e-9);
  near(signal.riskReward, 2, 1e-9);
  // The crossing really happened on this candle and not the one before.
  assert.ok(prepared.seriesValue("close", signal.signalIndex) > prepared.seriesValue("ema10", signal.signalIndex));
  assert.ok(prepared.seriesValue("close", signal.signalIndex, 1) <= prepared.seriesValue("ema10", signal.signalIndex, 1));
});

test("signals never change when future candles change (no look-ahead)", () => {
  const candles = crossingCandles();
  const compiled = compileStrategy(hourlyDefinition({ series: {
    close: { type: "price", field: "close" },
    ema10: { type: "ema", period: 10 },
    trend: { type: "structureTrend" },
    rsi: { type: "rsi", period: 14 },
  } }));
  const full = compiled.prepare({ entryCandles: candles });
  const cut = 36;
  const distorted = candles.map((candle, index) =>
    index < cut ? candle : { ...candle, open: candle.open * 1.3, high: candle.high * 1.4, low: candle.low * 0.6, close: candle.close * 0.7 },
  );
  const changed = compiled.prepare({ entryCandles: distorted });
  for (let index = 0; index < cut; index += 1) {
    assert.deepEqual(changed.entry(index), full.entry(index), `signal at ${index}`);
    for (const name of ["close", "ema10", "trend", "rsi"]) {
      assert.equal(changed.seriesValue(name, index), full.seriesValue(name, index), `${name} at ${index}`);
    }
  }
});

test("a daily series only becomes visible once that day has closed", () => {
  const start = Date.UTC(2026, 0, 1);
  const hourly = candlesFrom(Array.from({ length: 72 }, () => 1.1), start, HOUR);
  const daily = [1, 2, 3].map((close, index) => ({
    time: new Date(start + index * DAY).toISOString(),
    open: close,
    high: close,
    low: close,
    close,
  }));
  const prepared = compileStrategy(hourlyDefinition({
    series: {
      close: { type: "price", field: "close" },
      dailyClose: { type: "price", field: "close", timeframe: "D1" },
    },
    entry: { long: { op: ">", left: "dailyClose", right: 0 } },
  })).prepare({ entryCandles: hourly, dailyCandles: daily });
  // Jan 1 22:00 candle closes at 23:00: Jan 1's daily candle is still open.
  assert.equal(prepared.seriesValue("dailyClose", 22), null);
  // Jan 1 23:00 candle closes exactly when the day ends, so the day is known.
  assert.equal(prepared.seriesValue("dailyClose", 23), 1);
  assert.equal(prepared.seriesValue("dailyClose", 47), 2);
  // Offsets count candles of the series' own timeframe.
  assert.equal(prepared.seriesValue("dailyClose", 47, 1), 1);
});

test("a weekly series appears only after the week's last daily candle closes", () => {
  const sunday = Date.UTC(2026, 0, 4);
  const daily = [];
  for (let week = 0; week < 2; week += 1) {
    for (let day = 0; day < 6; day += 1) {
      const close = 10 + week * 10 + day;
      daily.push({
        time: new Date(sunday + (week * 7 + day) * DAY).toISOString(),
        open: close,
        high: close + 0.5,
        low: close - 0.5,
        close,
      });
    }
  }
  const hourly = candlesFrom(Array.from({ length: 14 * 24 }, () => 1.1), sunday, HOUR);
  const prepared = compileStrategy(hourlyDefinition({
    series: {
      close: { type: "price", field: "close" },
      weeklyClose: { type: "price", field: "close", timeframe: "W1" },
    },
    entry: { long: { op: ">", left: "weeklyClose", right: 0 } },
  })).prepare({ entryCandles: hourly, dailyCandles: daily });
  const fridayIndex = 5 * 24;
  assert.equal(prepared.seriesValue("weeklyClose", fridayIndex + 22), null);
  assert.equal(prepared.seriesValue("weeklyClose", fridayIndex + 23), 15);
  // The second week is the last one, with a Friday candle, so it is complete.
  assert.equal(prepared.seriesValue("weeklyClose", 12 * 24 + 23), 25);
});

test("hourly series built from 15-minute entries need the full hour", () => {
  const start = Date.UTC(2026, 0, 5);
  const quarter = candlesFrom(Array.from({ length: 16 }, (_, index) => 1 + index), start, 15 * 60 * 1000, 0);
  const prepared = compileStrategy({
    meta: { name: "M15" },
    entryTimeframe: "M15",
    series: {
      close: { type: "price", field: "close" },
      hourClose: { type: "price", field: "close", timeframe: "H1" },
    },
    entry: { long: { op: ">", left: "hourClose", right: 0 } },
    stop: { type: "pips", pips: 10 },
    target: { type: "rr", r: 1 },
  }).prepare({ entryCandles: quarter });
  assert.equal(prepared.seriesValue("hourClose", 2), null);
  assert.equal(prepared.seriesValue("hourClose", 3), 4);
  assert.equal(prepared.seriesValue("hourClose", 7), 8);
});

test("filters, risk caps and contradictory sides stop entries", () => {
  const candles = crossingCandles();
  const always = { op: ">", left: "close", right: 0 };
  const base = {
    series: { close: { type: "price", field: "close" } },
    entry: { long: always },
    stop: { type: "signalCandle", bufferAtr: 0.5 },
  };
  const open = compileStrategy(hourlyDefinition(base)).prepare({ entryCandles: candles });
  assert.ok(open.entry(20));

  // Candles start at 00:00 UTC, so candle 20 is 20:00 and candle 32 is 08:00 the
  // next day. Allow only 07:00-12:00.
  const sessioned = compileStrategy(hourlyDefinition({ ...base, filters: { sessions: [{ startHour: 7, endHour: 12 }] } }))
    .prepare({ entryCandles: candles });
  assert.equal(sessioned.entry(20), null);
  assert.ok(sessioned.entry(32));

  const capped = compileStrategy(hourlyDefinition({ ...base, stop: { type: "signalCandle", bufferAtr: 0.5, maxStopAtr: 0.5 } }))
    .prepare({ entryCandles: candles });
  assert.equal(capped.entry(20), null);

  const both = compileStrategy(hourlyDefinition({ ...base, entry: { long: always, short: always } }))
    .prepare({ entryCandles: candles });
  assert.equal(both.entry(20), null);

  const demanding = compileStrategy(hourlyDefinition({ ...base, target: { type: "rr", r: 2 }, filters: { minRewardRisk: 3 } }))
    .prepare({ entryCandles: candles });
  assert.equal(demanding.entry(20), null);
});

test("short entries mirror long entries and exits are per side", () => {
  const closes = [
    ...Array.from({ length: 30 }, (_, index) => 1.1 + index * 0.001),
    ...Array.from({ length: 12 }, (_, index) => 1.129 - index * 0.003),
  ];
  const candles = candlesFrom(closes, Date.UTC(2026, 0, 5), HOUR);
  const compiled = compileStrategy(hourlyDefinition({
    entry: { short: { op: "crossesBelow", left: "close", right: "ema10" } },
    exits: {
      long: [{ op: "crossesBelow", left: "close", right: "ema10" }],
      short: [{ op: "crossesAbove", left: "close", right: "ema10" }],
    },
  }));
  const prepared = compiled.prepare({ entryCandles: candles });
  const signal = candles.map((_, index) => prepared.entry(index)).find(Boolean);
  assert.equal(signal.direction, "SELL");
  assert.ok(signal.stopLoss > candles[signal.signalIndex].high);
  assert.ok(signal.takeProfit < signal.entryReference);
  assert.equal(prepared.exit(signal.signalIndex, "BUY"), true);
  assert.equal(prepared.exit(signal.signalIndex, "SELL"), false);
});

test("level targets must lie beyond price and rising/between conditions work", () => {
  const candles = crossingCandles();
  const compiled = compileStrategy(hourlyDefinition({
    series: {
      close: { type: "price", field: "close" },
      high20: { type: "highest", period: 20, source: "high" },
    },
    entry: {
      long: {
        all: [
          { op: "rising", series: "close", candles: 3 },
          { op: "between", value: "close", low: 1.15, high: 1.25 },
        ],
      },
    },
    target: { type: "level", longSeries: "high20" },
  }));
  const prepared = compiled.prepare({ entryCandles: candles });
  const fired = candles.map((_, index) => prepared.entry(index)).filter(Boolean);
  for (const signal of fired) {
    assert.ok(signal.takeProfit > signal.entryReference);
    assert.equal(signal.direction, "BUY");
  }
  // The 20-candle high sits below price once the rally makes new highs, so
  // those candles correctly produce no signal instead of a backwards target.
  assert.ok(prepared.entry(candles.length - 1) === null || prepared.entry(candles.length - 1).takeProfit > candles.at(-1).close);
});
