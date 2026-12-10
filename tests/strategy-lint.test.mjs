import assert from "node:assert/strict";
import test from "node:test";
import { cannotTrade, describeLintPath, lintStrategy } from "../packages/shared/src/strategy-dsl/lint.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";

const base = (overrides = {}) => ({
  meta: { name: "t" },
  entryTimeframe: "H1",
  series: {
    close: { type: "price", field: "close" },
    ema20: { type: "ema", period: 20 },
    ema20b: { type: "ema", period: 20, source: "close", timeframe: "H1" },
    ema50: { type: "ema", period: 50 },
    bull: { type: "pattern", pattern: "engulfing", direction: "bullish" },
    bear: { type: "pattern", pattern: "engulfing", direction: "bearish" },
  },
  entry: { long: { all: [{ op: ">", left: "close", right: "ema50" }] }, short: { all: [{ op: "<", left: "close", right: "ema50" }] } },
  stop: { type: "atr", multiple: 1.5 },
  target: { type: "rr", r: 2 },
  ...overrides,
});

const levels = (result, level) => result.findings.filter((finding) => finding.level === level);

test("the built-in presets have nothing that can never be true", () => {
  for (const preset of STRATEGY_PRESETS) {
    const result = lintStrategy(preset.definition);
    assert.deepEqual(levels(result, "never"), [], preset.name);
    assert.equal(cannotTrade(result), false, preset.name);
  }
});

test("a value compared with itself, or an identical indicator under another name, can never be true", () => {
  const result = lintStrategy(base({ entry: { long: { all: [{ op: "<", left: "ema20", right: "ema20b" }] } } }));
  assert.equal(result.sides.long, "never");
  assert.equal(result.sides.short, "none");
  assert.equal(cannotTrade(result), true);
  assert.match(levels(result, "never")[0].message, /ema20 and ema20b are the same indicator/);
  assert.ok(result.findings.some((finding) => /"ema20", "ema20b" are the same indicator/.test(finding.message)));
});

test(">= of a value with itself is always true, not impossible", () => {
  const result = lintStrategy(base({ entry: { long: { all: [{ op: ">=", left: "close", right: "close" }, { op: ">", left: "close", right: "ema50" }] } } }));
  assert.equal(result.sides.long, "ok");
  assert.ok(result.findings.some((finding) => finding.level === "warning" && /always true/.test(finding.message)));
});

test("contradictions inside one rule: above and below, rising and falling", () => {
  const above = lintStrategy(base({ entry: { long: { all: [{ op: ">", left: "close", right: "ema50" }, { op: ">", left: "ema50", right: "close" }] } } }));
  assert.equal(above.sides.long, "never");
  const rise = lintStrategy(base({ entry: { long: { all: [{ op: "rising", series: "ema20", candles: 2 }, { op: "falling", series: "ema20b", candles: 2 }] } } }));
  assert.equal(rise.sides.long, "never");
  // In an "any" group one impossible branch does not stop the others.
  const either = lintStrategy(base({ entry: { long: { any: [{ op: "<", left: "close", right: "close" }, { op: ">", left: "close", right: "ema50" }] } } }));
  assert.equal(either.sides.long, "ok");
});

test("repeats, patterns on the wrong side, 'falling' on a pattern, and unused indicators", () => {
  const result = lintStrategy(base({
    entry: {
      long: { all: [{ op: "rising", series: "bull", candles: 1 }, { op: "rising", series: "bull", candles: 1 }] },
      short: { all: [{ op: "rising", series: "bull", candles: 1 }, { op: "falling", series: "bear", candles: 1 }] },
    },
  }));
  assert.ok(result.findings.some((finding) => /repeats condition 1/.test(finding.message)));
  assert.ok(result.findings.some((finding) => /sell rule waits for a bullish pattern/.test(finding.message)));
  assert.ok(result.findings.some((finding) => /"falling" means it was on the previous candle/.test(finding.message)));
  assert.ok(result.findings.some((finding) => /never used: "close", "ema20", "ema20b", "ema50"/.test(finding.message)));
  assert.equal(cannotTrade(result), false);
});

test("places are described in words", () => {
  assert.equal(describeLintPath("entry.long.all[3]"), "Buy rule, condition 4");
  assert.equal(describeLintPath("entry.short.all[0].any[1]"), "Sell rule, condition 1.2");
  assert.equal(describeLintPath("exits.long[0]"), "Buy exit, condition 1");
  assert.equal(describeLintPath("series.ema20"), "Indicators");
});
