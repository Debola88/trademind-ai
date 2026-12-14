// Strategy definition -> MetaTrader 5 Expert Advisor (MQL5).
// MetaTrader 4 (MQL4) is not produced: its indicator and order functions differ.
// See common.mjs for what is and is not exported.

import { exportableDefinition, headerLines, ident, quoted } from "./common.mjs";

const num = (value) => (Number.isInteger(value) ? `${value}.0` : String(Number(value)));
const TF = { M15: "PERIOD_M15", H1: "PERIOD_H1", H4: "PERIOD_H4", D1: "PERIOD_D1" };
const PRICE = { open: "PRICE_OPEN", high: "PRICE_HIGH", low: "PRICE_LOW", close: "PRICE_CLOSE" };

const TFC = (name) => name; // timeframe constant, already in MQL5 form

/** Value of a series: V_x(base, offset). `base` counts entry candles back (1 = the candle that just closed); `offset` counts the series' own candles back. */
const valueCall = (name, base, offset = 0) => `V_${ident(name)}(${base}, ${offset})`;

function operand(o, base) {
  if (typeof o === "number") return num(o);
  const name = typeof o === "string" ? o : o.series;
  return valueCall(name, base, typeof o === "string" ? 0 : o.offset ?? 0);
}

function condition(c) {
  if ("all" in c) return `(${c.all.map(condition).join(" && ")})`;
  if ("any" in c) return `(${c.any.map(condition).join(" || ")})`;
  if ("not" in c) return `(!${condition(c.not)})`;
  switch (c.op) {
    case "between": return `BETWEEN(${operand(c.value, 1)}, ${operand(c.low, 1)}, ${operand(c.high, 1)})`;
    case "rising":
    case "falling": {
      const fn = c.op === "rising" ? "GT" : "LT";
      const parts = Array.from({ length: c.candles }, (_, k) => `${fn}(${valueCall(c.series, 1, k)}, ${valueCall(c.series, 1, k + 1)})`);
      return `(${parts.join(" && ")})`;
    }
    case "crossesAbove": return `CROSS_UP(${operand(c.left, 1)}, ${operand(c.right, 1)}, ${operand(c.left, 2)}, ${operand(c.right, 2)})`;
    case "crossesBelow": return `CROSS_DOWN(${operand(c.left, 1)}, ${operand(c.right, 1)}, ${operand(c.left, 2)}, ${operand(c.right, 2)})`;
    default: return `${{ ">": "GT", ">=": "GE", "<": "LT", "<=": "LE" }[c.op]}(${operand(c.left, 1)}, ${operand(c.right, 1)})`;
  }
}

/**
 * One MQL5 function per series. A series on a higher timeframe is read at the
 * last completed candle of that timeframe as of the entry candle (the tester's
 * rule); `offset` then counts that timeframe's own candles back.
 */
function seriesFunction(name, s, entryTf) {
  const id = ident(name);
  const htf = s.timeframe && s.timeframe !== entryTf;
  const F = htf ? TF[s.timeframe] : "tf";
  const head = `double V_${id}(int base, int offset)`;
  // idx: which candle of that series to read.
  const idx = htf ? "ix" : "(base + offset)";
  const pre = htf ? "int ix = iBarShift(_Symbol, " + F + ", iTime(_Symbol, tf, base), false); if(ix < 0) return NA; ix += 1 + offset; " : "";
  const buf = (index) => `{ ${pre}return BUF(h_${id}, ${index}, ${idx}); }`;
  switch (s.type) {
    case "price": return { handle: null, body: `${head} { ${pre}return ${{ open: "iOpen", high: "iHigh", low: "iLow", close: "iClose" }[s.field]}(_Symbol, ${F}, ${idx}); }` };
    case "ema": return { handle: `iMA(_Symbol, ${F}, ${s.period}, 0, MODE_EMA, ${PRICE[s.source ?? "close"]})`, body: `${head} ${buf(0)}` };
    case "sma": return { handle: `iMA(_Symbol, ${F}, ${s.period}, 0, MODE_SMA, ${PRICE[s.source ?? "close"]})`, body: `${head} ${buf(0)}` };
    case "rsi": return { handle: `iRSI(_Symbol, ${F}, ${s.period}, PRICE_CLOSE)`, body: `${head} ${buf(0)}` };
    case "atr": return { handle: `iATR(_Symbol, ${F}, ${s.period})`, body: `${head} ${buf(0)}` };
    case "macd": {
      const h = `iMACD(_Symbol, ${F}, ${s.fast}, ${s.slow}, ${s.signal}, PRICE_CLOSE)`;
      if (s.output === "histogram") return { handle: h, body: `${head} { double a = BUF(h_${id}, 0, ${idx}), b = BUF(h_${id}, 1, ${idx}); return (a == NA || b == NA) ? NA : a - b; }` };
      return { handle: h, body: `${head} ${buf(s.output === "signal" ? 1 : 0)}` };
    }
    // Slowing 1 makes %K the raw stochastic, as in the tester; %D is its simple average.
    case "stochastic": return { handle: `iStochastic(_Symbol, ${F}, ${s.kPeriod}, ${s.dPeriod}, 1, MODE_SMA, STO_LOWHIGH)`, body: `${head} ${buf(s.output === "d" ? 1 : 0)}` };
    case "bollinger": return { handle: `iBands(_Symbol, ${F}, ${s.period}, 0, ${num(s.stdDev)}, PRICE_CLOSE)`, body: `${head} ${buf(s.output === "upper" ? 1 : s.output === "lower" ? 2 : 0)}` };
    case "donchian": return { handle: null, body: `${head} { ${pre}return EXTREME(${s.output === "low" ? "false" : "true"}, ${s.output === "low" ? "PRICE_LOW" : "PRICE_HIGH"}, ${s.period}, ${idx}, ${F}); }` };
    case "highest": return { handle: null, body: `${head} { ${pre}return EXTREME(true, ${PRICE[s.source ?? "high"]}, ${s.period}, ${idx}, ${F}); }` };
    case "lowest": return { handle: null, body: `${head} { ${pre}return EXTREME(false, ${PRICE[s.source ?? "low"]}, ${s.period}, ${idx}, ${F}); }` };
    case "ibs": return { handle: null, body: `${head} { ${pre}double h = iHigh(_Symbol, ${F}, ${idx}), l = iLow(_Symbol, ${F}, ${idx}), c = iClose(_Symbol, ${F}, ${idx}); return h > l ? MathMin(1.0, MathMax(0.0, (c - l) / (h - l))) : 0.5; }` };
    default: throw new Error(`Unsupported series ${s.type}`);
  }
}

const HELPERS = `const double NA = DBL_MAX;
bool GT(double a, double b) { return a != NA && b != NA && a > b; }
bool GE(double a, double b) { return a != NA && b != NA && a >= b; }
bool LT(double a, double b) { return a != NA && b != NA && a < b; }
bool LE(double a, double b) { return a != NA && b != NA && a <= b; }
bool BETWEEN(double v, double lo, double hi) { return v != NA && lo != NA && hi != NA && v >= lo && v <= hi; }
bool CROSS_UP(double l0, double r0, double l1, double r1) { return l0 != NA && r0 != NA && l1 != NA && r1 != NA && l1 <= r1 && l0 > r0; }
bool CROSS_DOWN(double l0, double r0, double l1, double r1) { return l0 != NA && r0 != NA && l1 != NA && r1 != NA && l1 >= r1 && l0 < r0; }
double BUF(int handle, int index, int shift)
{
   double a[1];
   if(handle == INVALID_HANDLE || CopyBuffer(handle, index, shift, 1, a) != 1) return NA;
   return a[0];
}
// Highest or lowest value of one price field over \`period\` candles ending \`shift\` candles back (the candle itself included).
double EXTREME(bool highest, ENUM_APPLIED_PRICE price, int period, int shift, ENUM_TIMEFRAMES frame)
{
   double a[];
   int got = 0;
   if(price == PRICE_OPEN) got = CopyOpen(_Symbol, frame, shift, period, a);
   else if(price == PRICE_HIGH) got = CopyHigh(_Symbol, frame, shift, period, a);
   else if(price == PRICE_LOW) got = CopyLow(_Symbol, frame, shift, period, a);
   else got = CopyClose(_Symbol, frame, shift, period, a);
   if(got != period) return NA;
   double best = a[0];
   for(int i = 1; i < period; i++) best = highest ? MathMax(best, a[i]) : MathMin(best, a[i]);
   return best;
}`;

function filterBody(d) {
  const f = d.filters ?? {};
  const L = ["   // The candle that just closed opened one period ago, in UTC (the tester reads its hours and day in UTC)."];
  if (!f.days?.length && !f.sessions?.length) return { code: "   return true;", uses: false };
  L.push("   datetime t = TimeGMT();", "   t = t - (t % PeriodSeconds(tf)) - PeriodSeconds(tf);", "   MqlDateTime dt; TimeToStruct(t, dt);");
  if (f.days?.length) L.push(`   if(!(${f.days.map((x) => `dt.day_of_week == ${x}`).join(" || ")})) return false;`);
  if (f.sessions?.length) {
    const parts = f.sessions.map((s) => (s.startHour <= s.endHour ? `(dt.hour >= ${s.startHour} && dt.hour < ${s.endHour})` : `(dt.hour >= ${s.startHour} || dt.hour < ${s.endHour})`));
    L.push(`   if(!(${parts.join(" || ")})) return false;`);
  }
  L.push("   return true;");
  return { code: L.join("\n"), uses: true };
}

/** @returns {{ filename: string, code: string, notes: string[] }} */
export function toMql5(input) {
  const d = exportableDefinition(input, "mql5");
  const names = Object.keys(d.series);
  const fns = names.map((n) => ({ name: n, ...seriesFunction(n, d.series[n], d.entryTimeframe) }));
  const L = [];
  headerLines(d, "mql5").forEach((line) => L.push(`// ${line}`));
  L.push(
    `#property description "${quoted(d.meta.name)}"`,
    `#include <Trade/Trade.mqh>`,
    "",
    `input double RiskPercent = ${num(d.risk?.riskPercent ?? 1)};   // risk per trade, % of equity`,
    `input long   MagicNumber = 240601;`,
    ...(d.stop.type === "pips" || d.stop.type === "points" ? [`input double PipSize = 0.0001; // size of one ${d.stop.type === "points" ? "point" : "pip"} in price (0.0001 most FX, 0.01 JPY pairs, 1 most index CFDs)`] : []),
    "",
    `ENUM_TIMEFRAMES tf = ${TF[d.entryTimeframe]};`,
    "CTrade trade;",
    "datetime lastBar = 0;",
    ...fns.filter((f) => f.handle).map((f) => `int h_${ident(f.name)} = INVALID_HANDLE;`),
    "int h_atr14 = INVALID_HANDLE;",
    "",
    HELPERS,
    "",
    ...fns.map((f) => f.body),
    "double ATR14(int shift) { return BUF(h_atr14, 0, shift); }",
    "",
    "bool FiltersPass()", "{", filterBody(d).code, "}", "",
  );
  const stopAt = (isBuy) => {
    const buf = `${num(d.stop.bufferAtr ?? 0)} * atr`;
    switch (d.stop.type) {
      case "atr": return `signalClose ${isBuy ? "-" : "+"} ${num(d.stop.multiple)} * BUF(h_stopatr, 0, 1)`;
      case "signalCandle": return isBuy ? `iLow(_Symbol, tf, 1) - ${buf}` : `iHigh(_Symbol, tf, 1) + ${buf}`;
      case "swing": {
        const series = isBuy ? d.stop.longSeries : d.stop.shortSeries;
        return series ? `(${valueCall(series, 1)} == NA ? NA : ${valueCall(series, 1)} ${isBuy ? "-" : "+"} ${buf})` : "NA";
      }
      default: return `signalClose ${isBuy ? "-" : "+"} ${num(d.stop.type === "points" ? d.stop.points : d.stop.pips)} * PipSize`;
    }
  };
  const targetAt = (isBuy) => {
    if (d.target.type === "rr") return `signalClose ${isBuy ? "+" : "-"} ${num(d.target.r)} * MathAbs(signalClose - sl)`;
    if (d.target.type === "atr") return `signalClose ${isBuy ? "+" : "-"} ${num(d.target.multiple)} * atr`;
    if (d.target.type === "level") {
      const series = isBuy ? d.target.longSeries : d.target.shortSeries;
      return series ? valueCall(series, 1) : "NA";
    }
    return "0.0";
  };
  const maxStop = d.stop.maxStopAtr !== undefined ? ` || MathAbs(signalClose - sl) > ${num(d.stop.maxStopAtr)} * atr` : "";
  L.push(
    "double LotsFor(double entry, double sl)",
    "{",
    "   double riskMoney = AccountInfoDouble(ACCOUNT_EQUITY) * RiskPercent / 100.0;",
    "   double tickSize = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE), tickValue = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);",
    "   double lossPerLot = MathAbs(entry - sl) / tickSize * tickValue;",
    "   if(lossPerLot <= 0) return 0;",
    "   double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP), lots = MathFloor(riskMoney / lossPerLot / step) * step;",
    "   lots = MathMin(lots, SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX));",
    "   return lots < SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN) ? 0 : lots;",
    "}",
    "",
    "bool HavePosition(long &type, datetime &opened)",
    "{",
    "   for(int i = PositionsTotal() - 1; i >= 0; i--)",
    "      if(PositionGetSymbol(i) == _Symbol && PositionGetInteger(POSITION_MAGIC) == MagicNumber)",
    "      { type = PositionGetInteger(POSITION_TYPE); opened = (datetime)PositionGetInteger(POSITION_TIME); return true; }",
    "   return false;",
    "}",
    "",
    "void CloseMine() { for(int i = PositionsTotal() - 1; i >= 0; i--) if(PositionGetSymbol(i) == _Symbol && PositionGetInteger(POSITION_MAGIC) == MagicNumber) trade.PositionClose(PositionGetInteger(POSITION_TICKET)); }",
    "",
    "int OnInit()",
    "{",
    `   if(Period() != tf) Print("Attach this Expert Advisor to a ${d.entryTimeframe} chart: it reads its rules on that timeframe.");`,
    "   trade.SetExpertMagicNumber(MagicNumber);",
    "   h_atr14 = iATR(_Symbol, tf, 14);",
    ...fns.filter((f) => f.handle).map((f) => `   h_${ident(f.name)} = ${f.handle};`),
    ...(d.stop.type === "atr" ? [`   h_stopatr = iATR(_Symbol, tf, ${d.stop.period ?? 14});`] : []),
    "   return INIT_SUCCEEDED;",
    "}",
    "",
    "void OnTick()",
    "{",
    "   datetime bar = iTime(_Symbol, tf, 0);",
    "   if(bar == lastBar) return;   // act once per new candle, on the candle that just closed",
    "   lastBar = bar;",
    "   long type = -1; datetime opened = 0;",
    "   bool have = HavePosition(type, opened);",
  );
  if (d.exits?.long?.length) L.push(`   if(have && type == POSITION_TYPE_BUY && (${d.exits.long.map(condition).join(" || ")})) { CloseMine(); return; }`);
  if (d.exits?.short?.length) L.push(`   if(have && type == POSITION_TYPE_SELL && (${d.exits.short.map(condition).join(" || ")})) { CloseMine(); return; }`);
  if (d.timeStopCandles) L.push(`   if(have && iBarShift(_Symbol, tf, opened) >= ${d.timeStopCandles}) { CloseMine(); return; }`);
  L.push(
    "   if(have || !FiltersPass()) return;",
    "   double atr = ATR14(1), signalClose = iClose(_Symbol, tf, 1);",
    "   if(atr == NA || atr <= 0) return;",
    `   bool longRule = ${d.entry.long ? condition(d.entry.long) : "false"};`,
    `   bool shortRule = ${d.entry.short ? condition(d.entry.short) : "false"};`,
    "   if(longRule == shortRule) return;   // both true on one candle is contradictory: take neither",
    "   bool isBuy = longRule;",
    "   double sl, tp;",
  );
  L.push(`   if(isBuy) { sl = ${stopAt(true)}; tp = ${targetAt(true)}; } else { sl = ${stopAt(false)}; tp = ${targetAt(false)}; }`);
  L.push(
    `   if(sl == NA || (isBuy ? sl >= signalClose : sl <= signalClose)${maxStop}) return;`,
    `   ${d.target.type === "none" ? "tp = 0.0;" : "if(tp == NA || (isBuy ? tp <= signalClose : tp >= signalClose)) return;"}`,
    ...(d.filters?.minRewardRisk !== undefined && d.target.type !== "none" ? [`   if(MathAbs(tp - signalClose) / MathAbs(signalClose - sl) < ${num(d.filters.minRewardRisk)}) return;`] : []),
    "   double entry = isBuy ? SymbolInfoDouble(_Symbol, SYMBOL_ASK) : SymbolInfoDouble(_Symbol, SYMBOL_BID);",
    "   if(isBuy ? sl >= entry : sl <= entry) return;",
    "   double lots = LotsFor(entry, sl);",
    "   if(lots <= 0) return;",
    "   if(isBuy) trade.Buy(lots, _Symbol, 0.0, NormalizeDouble(sl, _Digits), tp > 0 ? NormalizeDouble(tp, _Digits) : 0.0);",
    "   else trade.Sell(lots, _Symbol, 0.0, NormalizeDouble(sl, _Digits), tp > 0 ? NormalizeDouble(tp, _Digits) : 0.0);",
    "}",
  );
  let code = L.join("\n");
  if (d.stop.type === "atr") code = code.replace("int h_atr14 = INVALID_HANDLE;", "int h_atr14 = INVALID_HANDLE;\nint h_stopatr = INVALID_HANDLE;");
  return {
    filename: `${d.meta.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "strategy"}.mq5`,
    code: `${code}\n`,
    notes: [
      "In MetaEditor: File > New > Expert Advisor, paste this over the template, press Compile, then drag the EA onto a chart of the market and timeframe you want.",
      "This is MetaTrader 5 only. MetaTrader 4 uses a different language and is not produced.",
      "Stop and target are set from the candle's close, but the order is placed at the current price, so fills differ a little from the tester's next-open fill.",
      "Use a demo account first. Turn on Algo Trading in MetaTrader for it to place orders.",
    ],
  };
}
