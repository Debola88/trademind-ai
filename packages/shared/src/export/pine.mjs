// Strategy definition -> TradingView Pine Script v5 strategy.
// See common.mjs for what is and is not exported.

import { NEWS_EVENTS } from "../strategy-dsl/news-windows.mjs";
import { PINE_TF, exportableDefinition, headerLines, ident, quoted } from "./common.mjs";

const num = (value) => (Number.isInteger(value) ? String(value) : String(Number(value)));

function seriesExpr(s) {
  const src = s.source ?? "close";
  switch (s.type) {
    case "price": return s.field;
    case "ema": return `ta.ema(${src}, ${s.period})`;
    case "sma": return `ta.sma(${src}, ${s.period})`;
    case "rsi": return `ta.rsi(close, ${s.period})`;
    case "atr": return `ta.atr(${s.period})`;
    case "stochastic": return s.output === "d" ? `ta.sma(ta.stoch(close, high, low, ${s.kPeriod}), ${s.dPeriod})` : `ta.stoch(close, high, low, ${s.kPeriod})`;
    case "bollinger": {
      const mid = `ta.sma(close, ${s.period})`;
      if (s.output === "middle") return mid;
      return `${mid} ${s.output === "upper" ? "+" : "-"} ${num(s.stdDev)} * ta.stdev(close, ${s.period})`;
    }
    case "donchian": return s.output === "low" ? `ta.lowest(low, ${s.period})` : `ta.highest(high, ${s.period})`;
    case "highest": return `ta.highest(${s.source ?? "high"}, ${s.period})`;
    case "lowest": return `ta.lowest(${s.source ?? "low"}, ${s.period})`;
    case "ibs": return "(high > low ? math.min(1.0, math.max(0.0, (close - low) / (high - low))) : 0.5)";
    default: throw new Error(`Unsupported series ${s.type}`);
  }
}

/** @returns {{ filename: string, code: string, notes: string[] }} */
export function toPine(input) {
  const d = exportableDefinition(input, "pine");
  const isHtf = (name) => Boolean(d.series[name].timeframe) && d.series[name].timeframe !== d.entryTimeframe;
  // A higher-timeframe series read `offset` of its own candles back needs its own security() call.
  const htfOffsets = new Map();
  const ref = (name, offset = 0) => {
    if (!isHtf(name)) return offset > 0 ? `${ident(name)}[${offset}]` : ident(name);
    if (offset === 0) return ident(name);
    if (!htfOffsets.has(name)) htfOffsets.set(name, new Set());
    htfOffsets.get(name).add(offset);
    return `${ident(name)}_o${offset}`;
  };
  const operand = (o, extra = 0) => {
    if (typeof o === "number") return num(o);
    const name = typeof o === "string" ? o : o.series;
    return ref(name, (typeof o === "string" ? 0 : o.offset ?? 0) + extra);
  };
  const condition = (c) => {
    if ("all" in c) return `(${c.all.map(condition).join(" and ")})`;
    if ("any" in c) return `(${c.any.map(condition).join(" or ")})`;
    if ("not" in c) return `(not ${condition(c.not)})`;
    switch (c.op) {
      case "between": return `(${operand(c.value)} >= ${operand(c.low)} and ${operand(c.value)} <= ${operand(c.high)})`;
      case "rising":
      case "falling": {
        const sign = c.op === "rising" ? ">" : "<";
        return `(${Array.from({ length: c.candles }, (_, k) => `${ref(c.series, k)} ${sign} ${ref(c.series, k + 1)}`).join(" and ")})`;
      }
      case "crossesAbove": return `ta.crossover(${operand(c.left)}, ${operand(c.right)})`;
      case "crossesBelow": return `ta.crossunder(${operand(c.left)}, ${operand(c.right)})`;
      default: return `(${operand(c.left)} ${c.op} ${operand(c.right)})`;
    }
  };

  // Build the logic first (it records which higher-timeframe offsets it needs), then the declarations.
  const body = [];
  const long = d.entry.long ? condition(d.entry.long) : "false";
  const short = d.entry.short ? condition(d.entry.short) : "false";
  body.push("// Entry rules, evaluated when a candle closes", `longRule = ${long}`, `shortRule = ${short}`);
  body.push("// Both sides true on one candle is contradictory: take neither", "signalLong = longRule and not shortRule", "signalShort = shortRule and not longRule", "");

  const f = d.filters ?? {};
  body.push("// Filters", "inFilters = true");
  if (f.days?.length) body.push(`inFilters := inFilters and (${f.days.map((x) => `dayofweek(time, "UTC") == ${x + 1}`).join(" or ")})`);
  if (f.sessions?.length) {
    const parts = f.sessions.map((s) => (s.startHour <= s.endHour ? `(h >= ${s.startHour} and h < ${s.endHour})` : `(h >= ${s.startHour} or h < ${s.endHour})`));
    body.push(`h = hour(time, "UTC")`, `inFilters := inFilters and (${parts.join(" or ")})`);
  }
  if (f.avoidNews) {
    const { events, minutesBefore, minutesAfter } = f.avoidNews;
    body.push("// No entries near the usual release times (not a calendar of real events). The decision is made at the candle close.");
    for (const id of events) {
      const e = NEWS_EVENTS[id];
      const at = e.hour * 60 + e.minute;
      body.push(
        `nowMin_${id} = hour(time_close, "${e.zone}") * 60 + minute(time_close, "${e.zone}")`,
        `wd_${id} = dayofweek(time_close, "${e.zone}")`,
        `inFilters := inFilters and not (wd_${id} != dayofweek.saturday and wd_${id} != dayofweek.sunday and nowMin_${id} >= ${at - minutesBefore} and nowMin_${id} <= ${at + minutesAfter})`,
      );
    }
  }
  body.push("");

  const stopExpr = (isBuy) => {
    const sign = isBuy ? "-" : "+";
    const buffer = `${num(d.stop.bufferAtr ?? 0)} * atr14`;
    switch (d.stop.type) {
      case "atr": return `close ${sign} ${num(d.stop.multiple)} * ta.atr(${d.stop.period ?? 14})`;
      case "signalCandle": return isBuy ? `low - ${buffer}` : `high + ${buffer}`;
      case "swing": {
        const name = isBuy ? d.stop.longSeries : d.stop.shortSeries;
        return name ? `${ref(name)} ${sign} ${buffer}` : "na";
      }
      default: return `close ${sign} ${num(d.stop.type === "points" ? d.stop.points : d.stop.pips)} * pipSize`;
    }
  };
  const targetExpr = (isBuy) => {
    const sign = isBuy ? "+" : "-";
    if (d.target.type === "rr") return `close ${sign} ${num(d.target.r)} * math.abs(close - sl)`;
    if (d.target.type === "atr") return `close ${sign} ${num(d.target.multiple)} * atr14`;
    if (d.target.type === "level") {
      const name = isBuy ? d.target.longSeries : d.target.shortSeries;
      return name ? ref(name) : "na";
    }
    return "na";
  };
  const extra = [];
  if (d.stop.maxStopAtr !== undefined) extra.push(`math.abs(close - sl) <= ${num(d.stop.maxStopAtr)} * atr14`);
  if (f.minRewardRisk !== undefined) extra.push(`(na(tp) or math.abs(tp - close) / math.abs(close - sl) >= ${num(f.minRewardRisk)})`);
  body.push("var float sl = na", "var float tp = na", "");
  for (const [side, isBuy] of [["Long", true], ["Short", false]]) {
    body.push(
      `if strategy.position_size == 0 and ${isBuy ? "signalLong" : "signalShort"} and inFilters and atr14 > 0`,
      `    sl := ${stopExpr(isBuy)}`,
      `    tp := ${targetExpr(isBuy)}`,
      `    valid = ${[isBuy ? "sl < close" : "sl > close", isBuy ? "(na(tp) or tp > close)" : "(na(tp) or tp < close)", ...extra].join(" and ")}`,
      `    if valid`,
      `        qty = strategy.equity * (riskPercent / 100) / math.abs(close - sl)`,
      `        strategy.entry("${side}", strategy.${isBuy ? "long" : "short"}, qty=qty)`,
      "",
    );
  }
  body.push("// Stop and target stay where they were set when the signal appeared");
  body.push(`if strategy.position_size > 0`, `    strategy.exit("Exit long", "Long", stop=sl, limit=tp)`, `if strategy.position_size < 0`, `    strategy.exit("Exit short", "Short", stop=sl, limit=tp)`, "");
  if (d.exits?.long?.length) body.push(`if strategy.position_size > 0 and (${d.exits.long.map(condition).join(" or ")})`, `    strategy.close("Long", comment="Rule exit")`);
  if (d.exits?.short?.length) body.push(`if strategy.position_size < 0 and (${d.exits.short.map(condition).join(" or ")})`, `    strategy.close("Short", comment="Rule exit")`);
  if (d.timeStopCandles) body.push(`if strategy.position_size != 0 and (bar_index - strategy.opentrades.entry_bar_index(0)) >= ${d.timeStopCandles}`, `    strategy.close_all(comment="Time stop")`);

  const head = [];
  headerLines(d, "pine").forEach((line) => head.push(`// ${line}`));
  head.push("//@version=5");
  head.push(`strategy("${quoted(d.meta.name)}", overlay=true, pyramiding=0, initial_capital=10000, calc_on_every_tick=false, process_orders_on_close=false)`, "");
  head.push(`riskPercent = input.float(${num(d.risk?.riskPercent ?? 1)}, "Risk per trade (% of equity)", minval=0.05, maxval=10)`);
  if (d.stop.type === "pips" || d.stop.type === "points") {
    head.push(`pipSize = input.float(0.0001, "Size of one ${d.stop.type === "points" ? "point" : "pip"} in price (0.0001 for most FX pairs, 0.01 for JPY pairs, 1 for most index CFDs)")`);
  }
  head.push("", "// Indicators");
  for (const [name, s] of Object.entries(d.series)) {
    const id = ident(name);
    const htf = isHtf(name);
    if (s.type === "macd") {
      head.push(`[${id}_line, ${id}_sig, ${id}_hist] = ta.macd(close, ${s.fast}, ${s.slow}, ${s.signal})`);
      head.push(`${id} = ${id}_${s.output === "signal" ? "sig" : s.output === "histogram" ? "hist" : "line"}`);
    } else if (htf) {
      // The last completed higher-timeframe candle, as the tester uses (no look-ahead).
      head.push(`f_${id}() => ${seriesExpr(s)}`);
      head.push(`${id} = request.security(syminfo.tickerid, "${PINE_TF[s.timeframe]}", f_${id}()[1], lookahead=barmerge.lookahead_on)`);
      for (const k of [...(htfOffsets.get(name) ?? [])].sort((a, b) => a - b)) {
        head.push(`${id}_o${k} = request.security(syminfo.tickerid, "${PINE_TF[s.timeframe]}", f_${id}()[${1 + k}], lookahead=barmerge.lookahead_on)`);
      }
    } else {
      head.push(`${id} = ${seriesExpr(s)}`);
    }
  }
  head.push("atr14 = ta.atr(14)", "");
  return {
    filename: `${d.meta.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "strategy"}.pine`,
    code: `${[...head, ...body].join("\n")}\n`,
    notes: [
      "Paste it into TradingView's Pine Editor, add it to a chart of the market and timeframe you want, and read the Strategy Tester tab.",
      "Position size is risk-based on the distance to the stop. For pairs not quoted in your account currency the size is approximate.",
      "Rule exits and the time stop fill at the next candle's open here; the CorraTrade tester fills them at the candle's close.",
      ...(Object.values(d.series).some((s) => s.timeframe && s.timeframe !== d.entryTimeframe) ? ["Higher-timeframe indicators use the last completed candle of that timeframe."] : []),
    ],
  };
}
