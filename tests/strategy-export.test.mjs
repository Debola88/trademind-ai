import assert from "node:assert/strict";
import test from "node:test";
import { exportReport, exportStrategy, ExportError } from "../packages/shared/src/export/index.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";

const base = (extra = {}) => ({
  meta: { name: 'Test "quoted" name' },
  entryTimeframe: "H1",
  series: { close: { type: "price", field: "close" }, fast: { type: "ema", period: 9 }, slow: { type: "ema", period: 21 }, rsi: { type: "rsi", period: 14 } },
  entry: { long: { all: [{ op: "crossesAbove", left: "fast", right: "slow" }, { op: ">", left: "rsi", right: 50 }] }, short: { op: "crossesBelow", left: "fast", right: "slow" } },
  stop: { type: "atr", multiple: 1.5 },
  target: { type: "rr", r: 2 },
  ...extra,
});
const balanced = (code) => {
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  let inString = false;
  for (const ch of code.replace(/\/\/.*$/gm, "")) {
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (Object.values(pairs).includes(ch) && stack.pop() !== ch) return false;
  }
  return stack.length === 0 && !inString;
};

test("a simple crossover strategy exports to both platforms with the rules in them", () => {
  const pine = exportStrategy(base(), "pine");
  assert.match(pine.code, /\/\/@version=5/);
  assert.match(pine.code, /ta\.crossover\(s_fast, s_slow\)/);
  assert.match(pine.code, /s_rsi > 50/);
  assert.match(pine.code, /strategy\.entry\("Long"/);
  assert.match(pine.code, /close - 1\.5 \* ta\.atr\(14\)/);
  assert.match(pine.code, /2 \* math\.abs\(close - sl\)/);
  assert.match(pine.filename, /\.pine$/);
  const mql = exportStrategy(base(), "mql5");
  assert.match(mql.code, /CROSS_UP\(V_s_fast\(1, 0\), V_s_slow\(1, 0\), V_s_fast\(2, 0\), V_s_slow\(2, 0\)\)/);
  assert.match(mql.code, /iMA\(_Symbol, tf, 9, 0, MODE_EMA, PRICE_CLOSE\)/);
  assert.match(mql.code, /trade\.Buy\(/);
  assert.match(mql.filename, /\.mq5$/);
  for (const out of [pine, mql]) {
    assert.ok(balanced(out.code), "brackets balance");
    assert.doesNotMatch(out.code, /undefined|NaN|\[object/);
    assert.doesNotMatch(out.code.split("\n").filter((line) => !line.startsWith("//")).join("\n"), /"quoted"/, "the name is only ever in comments and a cleaned string");
  }
});

test("the strategy name cannot inject code", () => {
  const name = 'x")\nstrategy.close_all()//';
  const out = exportStrategy(base({ meta: { name } }), "pine").code;
  assert.ok(!out.split("\n").some((line) => line.trim().startsWith("strategy.close_all()")));
  assert.ok(!exportStrategy(base({ meta: { name } }), "mql5").code.split("\n").some((line) => line.trim().startsWith("strategy.close_all()")));
});

test("official strategies that use only supported parts export; the rest say exactly why not", () => {
  const byId = (id) => STRATEGY_PRESETS.find((p) => p.id === id).definition;
  for (const id of ["official-trend-pullback", "official-trend-trading"]) {
    const report = exportReport(byId(id));
    assert.deepEqual(report, { pine: [], mql5: [] }, id);
    for (const platform of ["pine", "mql5"]) {
      const out = exportStrategy(byId(id), platform);
      assert.ok(balanced(out.code), `${id} ${platform}`);
      assert.doesNotMatch(out.code, /undefined|NaN/);
    }
  }
  const blocked = exportReport(byId("ema-breakout-swing"));
  assert.ok(blocked.pine.some((reason) => /structureTrend/.test(reason)));
  assert.throws(() => exportStrategy(byId("ema-breakout-swing"), "pine"), ExportError);
});

test("higher-timeframe series read the last completed candle and keep their own offsets", () => {
  const d = base({
    series: { close: { type: "price", field: "close" }, dEma: { type: "ema", period: 50, timeframe: "D1" } },
    entry: { long: { all: [{ op: ">", left: "close", right: "dEma" }, { op: ">", left: "dEma", right: { series: "dEma", offset: 2 } }] } },
  });
  const pine = exportStrategy(d, "pine").code;
  assert.match(pine, /request\.security\(syminfo\.tickerid, "D", f_s_dEma\(\)\[1\], lookahead=barmerge\.lookahead_on\)/);
  assert.match(pine, /s_dEma_o2 = request\.security\(syminfo\.tickerid, "D", f_s_dEma\(\)\[3\]/);
  const mql = exportStrategy(d, "mql5").code;
  assert.match(mql, /iBarShift\(_Symbol, PERIOD_D1, iTime\(_Symbol, tf, base\), false\)/);
  assert.match(mql, /V_s_dEma\(1, 2\)/);
});

test("filters: days and sessions are written in UTC; the news filter is TradingView-only", () => {
  const d = base({ filters: { days: [1, 2], sessions: [{ startHour: 7, endHour: 16 }] } });
  const pine = exportStrategy(d, "pine").code;
  assert.match(pine, /dayofweek\(time, "UTC"\) == 2 or dayofweek\(time, "UTC"\) == 3/);
  assert.match(pine, /h >= 7 and h < 16/);
  assert.match(exportStrategy(d, "mql5").code, /dt\.day_of_week == 1 \|\| dt\.day_of_week == 2/);
  const news = base({ filters: { avoidNews: { events: ["us_morning"], minutesBefore: 30, minutesAfter: 15 } } });
  assert.match(exportStrategy(news, "pine").code, /America\/New_York/);
  assert.match(exportStrategy(news, "pine").code, /nowMin_us_morning >= 480 and nowMin_us_morning <= 525/);
  assert.throws(() => exportStrategy(news, "mql5"), /TradingView only/);
});

test("rules that cannot match are refused, never dropped silently", () => {
  for (const extra of [{ filters: { confirmCandles: 2 } }, { filters: { avoidWeekendHold: true } }, { risk: { maxDailyLosses: 2 } }]) {
    assert.throws(() => exportStrategy(base(extra), "pine"), ExportError);
    assert.throws(() => exportStrategy(base(extra), "mql5"), ExportError);
  }
});

test("time stop, rule exits, minimum reward and pip stops are written", () => {
  const d = base({ stop: { type: "pips", pips: 20 }, timeStopCandles: 12, exits: { long: [{ op: "<", left: "rsi", right: 40 }] }, filters: { minRewardRisk: 1.5 } });
  const pine = exportStrategy(d, "pine").code;
  assert.match(pine, /pipSize = input\.float\(0\.0001/);
  assert.match(pine, /entry_bar_index\(0\)\) >= 12/);
  assert.match(pine, /Rule exit/);
  assert.match(pine, />= 1\.5/);
  const mql = exportStrategy(d, "mql5").code;
  assert.match(mql, /iBarShift\(_Symbol, tf, opened\) >= 12/);
  assert.match(mql, /input double PipSize = 0\.0001/);
  assert.match(mql, /< 1\.5\) return;/);
});
