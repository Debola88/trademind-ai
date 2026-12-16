import type {
  Condition,
  Operand,
  SeriesDefinition,
  StrategyDefinition,
} from "@trademind/shared/strategy-dsl/schema";
import { describeNewsFilter } from "@trademind/shared/strategy-dsl/news-windows";

// Pure editing helpers for the visual strategy builder. The builder keeps a
// plain strategy definition as its only state; every change goes through these
// functions, which return a new definition and never mutate their input.

export type SeriesType = SeriesDefinition["type"];

export const SERIES_TYPE_LABELS: Record<SeriesType, string> = {
  price: "Price (open, high, low, close)",
  ema: "Exponential moving average (EMA)",
  sma: "Simple moving average (SMA)",
  rsi: "RSI",
  atr: "ATR (average true range)",
  macd: "MACD",
  stochastic: "Stochastic",
  bollinger: "Bollinger Bands",
  donchian: "Donchian channel",
  highest: "Highest value over N candles",
  lowest: "Lowest value over N candles",
  swing: "Swing high / low",
  structureTrend: "Market structure trend (+1 up, -1 down)",
  pattern: "Candle pattern",
  ibs: "IBS (where the close sits in the candle, 0 to 1)",
};

export const TIMEFRAME_LABELS: Record<string, string> = {
  M15: "15-minute",
  H1: "1-hour",
  H4: "4-hour",
  D1: "daily",
  W1: "weekly",
};

const DEFAULT_SERIES: Record<SeriesType, Omit<SeriesDefinition, "type" | "timeframe">> = {
  price: { field: "close" },
  ema: { period: 20 },
  sma: { period: 20 },
  rsi: { period: 14 },
  atr: { period: 14 },
  macd: { fast: 12, slow: 26, signal: 9, output: "line" },
  stochastic: { kPeriod: 14, dPeriod: 3, output: "k" },
  bollinger: { period: 20, stdDev: 2, output: "middle" },
  donchian: { period: 20, output: "high" },
  highest: { period: 20, source: "high" },
  lowest: { period: 20, source: "low" },
  swing: { kind: "low", strength: 2, basis: "body" },
  structureTrend: { strength: 2 },
  pattern: { pattern: "engulfing", direction: "bullish" },
  ibs: {},
};

const SERIES_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

export function defaultSeries(type: SeriesType): SeriesDefinition {
  return { type, ...DEFAULT_SERIES[type] };
}

/** A blank-but-valid starting strategy: a simple EMA cross with a 2R target. */
export function newStrategy(): StrategyDefinition {
  return {
    meta: { name: "My strategy" },
    entryTimeframe: "H1",
    series: {
      close: { type: "price", field: "close" },
      ema20: { type: "ema", period: 20 },
    },
    entry: { long: { op: "crossesAbove", left: "close", right: "ema20" } },
    stop: { type: "signalCandle", bufferAtr: 0.1, maxStopAtr: 3 },
    target: { type: "rr", r: 2 },
  };
}

export function uniqueSeriesName(series: Record<string, unknown>, base: string) {
  const clean = base.replace(/[^A-Za-z0-9_]/g, "") || "series";
  const start = /^[A-Za-z]/.test(clean) ? clean : `s${clean}`;
  if (!Object.hasOwn(series, start)) return start.slice(0, 32);
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${start.slice(0, 28)}${index}`;
    if (!Object.hasOwn(series, candidate)) return candidate;
  }
  return `${start.slice(0, 24)}${Date.now() % 10000}`;
}

export function addSeries(definition: StrategyDefinition, type: SeriesType): StrategyDefinition {
  const name = uniqueSeriesName(definition.series, type === "structureTrend" ? "trend" : type);
  return { ...definition, series: { ...definition.series, [name]: defaultSeries(type) } };
}

export function updateSeries(
  definition: StrategyDefinition,
  name: string,
  changes: Partial<SeriesDefinition> & Record<string, unknown>,
): StrategyDefinition {
  const current = definition.series[name];
  if (!current) return definition;
  const next = { ...current, ...changes } as SeriesDefinition;
  // Drop settings the user cleared so they fall back to defaults.
  for (const key of Object.keys(next)) {
    if ((next as Record<string, unknown>)[key] === undefined || (next as Record<string, unknown>)[key] === "") {
      delete (next as Record<string, unknown>)[key];
    }
  }
  return { ...definition, series: { ...definition.series, [name]: next } };
}

/** Switching type resets the settings, since they differ per indicator. */
export function changeSeriesType(
  definition: StrategyDefinition,
  name: string,
  type: SeriesType,
): StrategyDefinition {
  const current = definition.series[name];
  if (!current) return definition;
  const next: SeriesDefinition = { ...defaultSeries(type) };
  if (current.timeframe) next.timeframe = current.timeframe;
  return { ...definition, series: { ...definition.series, [name]: next } };
}

function operandReferences(operand: Operand | undefined, path: string, name: string, found: string[]) {
  if (operand === undefined || typeof operand === "number") return;
  const series = typeof operand === "string" ? operand : operand.series;
  if (series === name) found.push(path);
}

function conditionReferences(condition: Condition | undefined, path: string, name: string, found: string[]) {
  if (!condition) return;
  if ("all" in condition) {
    condition.all.forEach((child, index) => conditionReferences(child, `${path}.all[${index}]`, name, found));
  } else if ("any" in condition) {
    condition.any.forEach((child, index) => conditionReferences(child, `${path}.any[${index}]`, name, found));
  } else if ("not" in condition) {
    conditionReferences(condition.not, `${path}.not`, name, found);
  } else if (condition.op === "between") {
    operandReferences(condition.value, `${path}.value`, name, found);
    operandReferences(condition.low, `${path}.low`, name, found);
    operandReferences(condition.high, `${path}.high`, name, found);
  } else if ("series" in condition) {
    if (condition.series === name) found.push(`${path}.series`);
  } else {
    operandReferences(condition.left, `${path}.left`, name, found);
    operandReferences(condition.right, `${path}.right`, name, found);
  }
}

/** Where a series is used (entry/exit rules, stop and target), as readable paths. */
export function findReferences(definition: StrategyDefinition, name: string): string[] {
  const found: string[] = [];
  conditionReferences(definition.entry.long, "entry.long", name, found);
  conditionReferences(definition.entry.short, "entry.short", name, found);
  definition.exits?.long?.forEach((rule, index) => conditionReferences(rule, `exits.long[${index}]`, name, found));
  definition.exits?.short?.forEach((rule, index) => conditionReferences(rule, `exits.short[${index}]`, name, found));
  const stop = definition.stop as { longSeries?: string; shortSeries?: string };
  if (stop.longSeries === name) found.push("stop.longSeries");
  if (stop.shortSeries === name) found.push("stop.shortSeries");
  const target = definition.target as { longSeries?: string; shortSeries?: string };
  if (target.longSeries === name) found.push("target.longSeries");
  if (target.shortSeries === name) found.push("target.shortSeries");
  return found;
}

/** Removes a series unless a rule still uses it; then reports where. */
export function removeSeries(
  definition: StrategyDefinition,
  name: string,
): { definition: StrategyDefinition; blockedBy: string[] } {
  const blockedBy = findReferences(definition, name);
  if (blockedBy.length > 0) return { definition, blockedBy };
  const series = { ...definition.series };
  delete series[name];
  return { definition: { ...definition, series }, blockedBy: [] };
}

function renameOperand(operand: Operand, from: string, to: string): Operand {
  if (typeof operand === "number") return operand;
  if (typeof operand === "string") return operand === from ? to : operand;
  return operand.series === from ? { ...operand, series: to } : operand;
}

function renameInCondition(condition: Condition, from: string, to: string): Condition {
  if ("all" in condition) return { all: condition.all.map((child) => renameInCondition(child, from, to)) };
  if ("any" in condition) return { any: condition.any.map((child) => renameInCondition(child, from, to)) };
  if ("not" in condition) return { not: renameInCondition(condition.not, from, to) };
  if (condition.op === "between") {
    return {
      ...condition,
      value: renameOperand(condition.value, from, to),
      low: renameOperand(condition.low, from, to),
      high: renameOperand(condition.high, from, to),
    };
  }
  if ("series" in condition) {
    return condition.series === from ? { ...condition, series: to } : condition;
  }
  return {
    ...condition,
    left: renameOperand(condition.left, from, to),
    right: renameOperand(condition.right, from, to),
  };
}

export function validateSeriesName(definition: StrategyDefinition, from: string, to: string) {
  if (to === from) return null;
  if (!SERIES_NAME.test(to)) {
    return "Use a letter first, then letters, digits or underscores (32 characters at most).";
  }
  if (Object.hasOwn(definition.series, to)) return `"${to}" is already used by another indicator.`;
  return null;
}

/** Renames a series and every rule that refers to it. Returns the input if the name is invalid. */
export function renameSeries(definition: StrategyDefinition, from: string, to: string): StrategyDefinition {
  if (!Object.hasOwn(definition.series, from) || validateSeriesName(definition, from, to) !== null || to === from) {
    return definition;
  }
  const series: Record<string, SeriesDefinition> = {};
  for (const [name, item] of Object.entries(definition.series)) series[name === from ? to : name] = item;

  const swap = <T extends { longSeries?: string; shortSeries?: string }>(spec: T): T => ({
    ...spec,
    ...(spec.longSeries === from ? { longSeries: to } : {}),
    ...(spec.shortSeries === from ? { shortSeries: to } : {}),
  });
  const entry: StrategyDefinition["entry"] = {};
  if (definition.entry.long) entry.long = renameInCondition(definition.entry.long, from, to);
  if (definition.entry.short) entry.short = renameInCondition(definition.entry.short, from, to);
  const next: StrategyDefinition = {
    ...definition,
    series,
    entry,
    stop: swap(definition.stop as { longSeries?: string; shortSeries?: string }) as StrategyDefinition["stop"],
    target: swap(definition.target as { longSeries?: string; shortSeries?: string }) as StrategyDefinition["target"],
  };
  if (definition.exits) {
    next.exits = {
      ...(definition.exits.long ? { long: definition.exits.long.map((rule) => renameInCondition(rule, from, to)) } : {}),
      ...(definition.exits.short ? { short: definition.exits.short.map((rule) => renameInCondition(rule, from, to)) } : {}),
    };
  }
  return next;
}

// ---- Plain-English descriptions ----

export function describeSeries(name: string, series: SeriesDefinition): string {
  const frame = `${series.timeframe ? ` on the ${TIMEFRAME_LABELS[series.timeframe]} chart` : ""}${series.market ? ` of ${series.market}` : ""}`;
  const s = series as Record<string, string | number | undefined>;
  switch (series.type) {
    case "price":
      return `${name}: ${s.field} price${frame}`;
    case "ema":
      return `${name}: ${s.period}-period EMA of ${s.source ?? "close"}${frame}`;
    case "sma":
      return `${name}: ${s.period}-period SMA of ${s.source ?? "close"}${frame}`;
    case "rsi":
      return `${name}: RSI(${s.period})${frame}`;
    case "atr":
      return `${name}: ATR(${s.period})${frame}`;
    case "macd":
      return `${name}: MACD ${s.output ?? "line"} (${s.fast}, ${s.slow}, ${s.signal})${frame}`;
    case "stochastic":
      return `${name}: Stochastic %${String(s.output ?? "k").toUpperCase()} (${s.kPeriod}, ${s.dPeriod})${frame}`;
    case "bollinger":
      return `${name}: Bollinger ${s.output ?? "middle"} band (${s.period}, ${s.stdDev} deviations)${frame}`;
    case "donchian":
      return `${name}: Donchian ${s.output ?? "high"} over ${s.period} candles${frame}`;
    case "highest":
      return `${name}: highest ${s.source ?? "high"} of the last ${s.period} candles${frame}`;
    case "lowest":
      return `${name}: lowest ${s.source ?? "low"} of the last ${s.period} candles${frame}`;
    case "swing":
      return `${name}: latest confirmed swing ${s.kind} (${s.basis ?? "body"}, ${s.strength ?? 2} candles each side)${frame}`;
    case "structureTrend":
      return `${name}: market structure trend, +1 up / -1 down${frame}`;
    case "ibs":
      return `${name}: IBS, where the close sits in the candle's range (0 = low, 1 = high)${frame}`;
    default:
      return `${name}: ${s.direction} ${String(s.pattern).replace("_", " ")} candle${frame}`;
  }
}

export function describeOperand(operand: Operand): string {
  if (typeof operand === "number") return String(operand);
  if (typeof operand === "string") return operand;
  const offset = operand.offset ?? 0;
  if (offset === 0) return operand.series;
  return `${operand.series} from ${offset} candle${offset === 1 ? "" : "s"} ago`;
}

const OP_WORDS: Record<string, string> = {
  ">": "is above",
  ">=": "is at or above",
  "<": "is below",
  "<=": "is at or below",
  crossesAbove: "crosses above",
  crossesBelow: "crosses below",
};

type Described = { text: string; compound: boolean };

function describe(condition: Condition): Described {
  if ("all" in condition) return join(condition.all.map(describe), "and");
  if ("any" in condition) return join(condition.any.map(describe), "or");
  if ("not" in condition) return { text: `not (${describe(condition.not).text})`, compound: false };
  if (condition.op === "between") {
    return {
      text: `${describeOperand(condition.value)} is between ${describeOperand(condition.low)} and ${describeOperand(condition.high)}`,
      compound: false,
    };
  }
  if ("series" in condition) {
    return {
      text: `${condition.series} has ${condition.op === "rising" ? "risen" : "fallen"} for ${condition.candles} candle${condition.candles === 1 ? "" : "s"} in a row`,
      compound: false,
    };
  }
  return {
    text: `${describeOperand(condition.left)} ${OP_WORDS[condition.op]} ${describeOperand(condition.right)}`,
    compound: false,
  };
}

// Only groups with several parts need brackets when nested, so decide that from
// the structure rather than by searching the wording ("at or below" is not an "or").
function join(parts: Described[], word: string): Described {
  if (parts.length === 0) return { text: "(nothing yet)", compound: false };
  if (parts.length === 1) return parts[0];
  return {
    text: parts.map((part) => (part.compound ? `(${part.text})` : part.text)).join(` ${word} `),
    compound: true,
  };
}

export function describeCondition(condition: Condition): string {
  return describe(condition).text;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A short, plain-English list of what the strategy does. */
export function describeStrategy(definition: StrategyDefinition): string[] {
  const lines: string[] = [];
  lines.push(`Looks for entries on the ${TIMEFRAME_LABELS[definition.entryTimeframe]} chart.`);
  // Every rule is checked together at the close of each candle; nothing carries over.
  if (definition.entry.long) lines.push(`Buy at the close of a candle where ${describeCondition(definition.entry.long)}.`);
  if (definition.entry.short) lines.push(`Sell at the close of a candle where ${describeCondition(definition.entry.short)}.`);

  const stop = definition.stop as Record<string, number | string | undefined>;
  const cap = stop.maxStopAtr !== undefined ? ` Skip the trade if the stop would be wider than ${stop.maxStopAtr} ATR.` : "";
  if (stop.type === "atr") lines.push(`Stop: ${stop.multiple} × ATR(${stop.period ?? 14}) away from the entry candle's close.${cap}`);
  else if (stop.type === "signalCandle") {
    lines.push(`Stop: just beyond the entry candle's low (buys) or high (sells)${stop.bufferAtr ? `, plus ${stop.bufferAtr} ATR` : ""}.${cap}`);
  } else if (stop.type === "swing") {
    lines.push(`Stop: beyond ${stop.longSeries ?? "the swing low"} for buys and ${stop.shortSeries ?? "the swing high"} for sells${stop.bufferAtr ? `, plus ${stop.bufferAtr} ATR` : ""}.${cap}`);
  } else if (stop.type === "points") lines.push(`Stop: ${stop.points} points from the entry candle's close.${cap}`);
  else lines.push(`Stop: ${stop.pips} pips from the entry candle's close.${cap}`);

  const target = definition.target as Record<string, number | string | undefined>;
  if (target.type === "rr") lines.push(`Target: ${target.r} times the risk.`);
  else if (target.type === "atr") lines.push(`Target: ${target.multiple} × ATR away.`);
  else if (target.type === "level") lines.push(`Target: the level of ${target.longSeries ?? "-"} for buys and ${target.shortSeries ?? "-"} for sells.`);
  else lines.push("No fixed target; trades close on exit rules or a time stop.");

  for (const [side, word] of [["long", "buy"], ["short", "sell"]] as const) {
    for (const rule of definition.exits?.[side] ?? []) lines.push(`Close a ${word} when ${describeCondition(rule)}.`);
  }
  if (definition.timeStopCandles) lines.push(`Close any trade after ${definition.timeStopCandles} candles.`);

  const filters = definition.filters ?? {};
  if (filters.sessions?.length) {
    lines.push(
      `Only trade between ${filters.sessions.map((s) => `${String(s.startHour).padStart(2, "0")}:00 and ${String(s.endHour % 24).padStart(2, "0")}:00`).join(" or ")} UTC.`,
    );
  }
  if (filters.days?.length) lines.push(`Only trade on ${filters.days.map((day) => DAY_NAMES[day]).join(", ")}.`);
  if (filters.minRewardRisk) lines.push(`Skip trades that offer less than ${filters.minRewardRisk}R at the real entry price.`);
  if (filters.avoidWeekendHold) lines.push("Close every trade before the market's weekend close and open none into it.");
  if (filters.confirmCandles) {
    lines.push(`Wait for confirmation: enter only if the entry rules still hold ${filters.confirmCandles} candle${filters.confirmCandles === 1 ? "" : "s"} after the setup appears.`);
  }
  if (filters.avoidNews) lines.push(describeNewsFilter(filters.avoidNews));
  if (filters.avoidOpenGapMinutes) lines.push(`Do not enter in the first ${filters.avoidOpenGapMinutes} minutes after the market opens.`);

  const risk = definition.risk ?? {};
  lines.push(`Risk ${risk.riskPercent ?? 1}% of the account on each trade${risk.maxDailyLosses ? `, and stop trading for the day after ${risk.maxDailyLosses} losses` : ""}.`);
  return lines;
}

/** One line per indicator, in trader language, for help text next to rules. */
export const SERIES_TYPE_HELP: Record<SeriesType, string> = {
  price: "The candle's open, high, low or close.",
  ema: "Average price that reacts faster to recent candles. Common: 20 (short), 50 (medium), 200 (long-term trend).",
  sma: "Plain average of the last N closes.",
  rsi: "Momentum from 0 to 100. Below 30 is often called oversold, above 70 overbought.",
  atr: "Average candle range: how much the market typically moves. Used to size stops to volatility.",
  macd: "Difference between two EMAs; crossing its signal line marks a momentum turn.",
  stochastic: "Where the close sits in the recent high-low range (0-100). %K is fast, %D its average.",
  bollinger: "A moving average with bands two standard deviations above and below.",
  donchian: "The highest high and lowest low of the last N candles; breakouts above or below are classic entries.",
  highest: "The highest value over the last N candles.",
  lowest: "The lowest value over the last N candles.",
  swing: "A confirmed turning point: a high (or low) with lower highs (higher lows) on both sides.",
  structureTrend: "+1 while making higher highs and higher lows, −1 for lower highs and lower lows.",
  pattern: "1 when the candle pattern (engulfing, doji, pin bar) appears, otherwise 0.",
  ibs: "Internal bar strength: 0 when the candle closed on its low, 1 on its high. Below 0.2 marks a weak close, often followed by a bounce in indices.",
};
