import assert from "node:assert/strict";
import test from "node:test";
import { evaluateLondonMomentumRules } from "../src/lib/london-momentum-rules.mjs";

function longCandles() {
  return [
    ...Array.from({ length: 5 }, (_, index) => ({
      time: new Date(Date.UTC(2024, 0, 8, 7 + index)).toISOString(),
      open: 1.25,
      high: 1.5,
      low: 1.35,
      close: 1.2,
    })),
    {
      time: "2024-01-08T08:00:00.000Z",
      open: 1.2,
      high: 1.6,
      low: 0.9,
      close: 1.25,
    },
  ];
}

function shortCandles() {
  return [
    ...Array.from({ length: 5 }, (_, index) => ({
      time: new Date(Date.UTC(2024, 0, 8, 7 + index)).toISOString(),
      open: 1.17,
      high: 1.185,
      low: 1.0,
      close: 1.18,
    })),
    {
      time: "2024-01-08T08:00:00.000Z",
      open: 1.3,
      high: 1.5,
      low: 1.0,
      close: 1.15,
    },
  ];
}

function evaluate(candles, ema20, ema50, enabledRules) {
  return evaluateLondonMomentumRules({
    candles,
    signalIndex: candles.length - 1,
    ema20,
    ema50,
    enabledRules,
  });
}

const allRulesEnabled = [true, true, true, true, true];

test("the five enabled rules allow a qualifying long and short", () => {
  assert.equal(evaluate(longCandles(), 1.2, 1.1, allRulesEnabled).direction, "BUY");
  assert.equal(evaluate(shortCandles(), 1.2, 1.3, allRulesEnabled).direction, "SELL");
});

test("disabling each failed long rule ignores only that rule", () => {
  const cases = [
    {
      index: 0,
      candles: longCandles(),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 1,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1
          ? { ...candle, time: "2024-01-08T12:00:00.000Z" }
          : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 2,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, low: 1.31 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 3,
      candles: longCandles().map((candle, index, candles) =>
        index < candles.length - 1 ? { ...candle, low: 0.8 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 4,
      candles: longCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, open: 1.3 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.1,
    },
  ];

  for (const { index, candles, ema20, ema50 } of cases) {
    assert.equal(
      evaluate(candles, ema20, ema50, allRulesEnabled).direction,
      "WAIT",
      `enabled rule ${index} should reject the long setup`,
    );
    const toggledRules = [...allRulesEnabled];
    toggledRules[index] = false;
    assert.equal(
      evaluate(candles, ema20, ema50, toggledRules).direction,
      "BUY",
      `disabled rule ${index} should not impose an alternate filter`,
    );
  }
});

test("disabling each failed short rule ignores only that rule", () => {
  const cases = [
    {
      index: 0,
      candles: shortCandles(),
      ema20: 1.2,
      ema50: 1.1,
    },
    {
      index: 1,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1
          ? { ...candle, time: "2024-01-08T12:00:00.000Z" }
          : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 2,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, high: 1.19 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 3,
      candles: shortCandles().map((candle, index, candles) =>
        index < candles.length - 1 ? { ...candle, high: 1.6 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
    {
      index: 4,
      candles: shortCandles().map((candle, index, candles) =>
        index === candles.length - 1 ? { ...candle, open: 1.1 } : candle,
      ),
      ema20: 1.2,
      ema50: 1.3,
    },
  ];

  for (const { index, candles, ema20, ema50 } of cases) {
    assert.equal(
      evaluate(candles, ema20, ema50, allRulesEnabled).direction,
      "WAIT",
      `enabled rule ${index} should reject the short setup`,
    );
    const toggledRules = [...allRulesEnabled];
    toggledRules[index] = false;
    assert.equal(
      evaluate(candles, ema20, ema50, toggledRules).direction,
      "SELL",
      `disabled rule ${index} should not impose an alternate filter`,
    );
  }
});

test("all rules disabled produces no candidate", () => {
  assert.equal(
    evaluate(longCandles(), 1.2, 1.1, [false, false, false, false, false]).direction,
    "WAIT",
  );
});
