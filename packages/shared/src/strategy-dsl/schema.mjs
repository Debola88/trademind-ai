// Strategy definition format and validator.
//
// A strategy is plain JSON, never code. A fixed interpreter evaluates a
// validated definition, so users can build and share strategies safely. The
// same validateStrategy() runs in the browser (for inline errors) and on the
// server (before anything is saved or counted).
//
// Shape:
//   {
//     meta: { name, description? },
//     entryTimeframe: "M15" | "H1" | "H4" | "D1",
//     series: { <name>: { type, timeframe?, ...params } },
//     entry: { long?: <condition>, short?: <condition> },
//     stop: { type: "atr" | "signalCandle" | "swing" | "pips" | "points", ..., maxStopAtr? },
//       (pips and points are the same distance: one instrument "point", see
//        instruments/registry.mjs. FX traders say pips, CFD traders points.)
//       (swing: longSeries = a swing LOW series, shortSeries = a swing HIGH series)
//     target: { type: "rr" | "atr" | "level" | "none", ... },
//       (level: longSeries / shortSeries = the price level to aim for)
//     exits?: { long?: [<condition>], short?: [<condition>] },
//     timeStopCandles?: number,
//     filters?: { sessions?, days?, minRewardRisk?, avoidWeekendHold?, avoidOpenGapMinutes?, avoidNews?, confirmCandles? },
//     risk?: { riskPercent?, maxDailyLosses? }
//   }
//
// Conditions are trees: { all: [...] }, { any: [...] }, { not: <condition> },
// or a comparison { op, left, right }. An operand is a number, a series name,
// or { series, offset } where offset 0 is the signal candle and 1 the one
// before it.

import { NEWS_EVENTS, NEWS_MAX_MINUTES } from "./news-windows.mjs";

export const TIMEFRAMES = Object.freeze(["M15", "H1", "H4", "D1", "W1"]);
export const ENTRY_TIMEFRAMES = Object.freeze(["M15", "H1", "H4", "D1"]);
// Strategies never name a market; it is chosen when testing or deploying. The
// full list lives in the instrument registry. PAIRS is the original FX set,
// kept for older pages and as the free plan's markets.
export { INSTRUMENT_SYMBOLS, isInstrumentSymbol } from "../instruments/registry.mjs";
import { INSTRUMENT_SYMBOLS as REGISTRY_SYMBOLS, REFERENCE_SYMBOLS } from "../instruments/registry.mjs";
export { ORIGINAL_FX_PAIRS as PAIRS } from "../instruments/registry.mjs";

/**
 * Markets a series may take its prices from instead of the traded market
 * ("market" on a series). The traded markets plus reference-only markets that
 * cannot be traded: the 10-year US Treasury note and German Bund. Their prices
 * move opposite to their yields (a rising price is falling yields).
 */
export const REFERENCE_MARKETS = REFERENCE_SYMBOLS;
const CROSS_MARKETS = [...REGISTRY_SYMBOLS, ...REFERENCE_MARKETS];

const TIMEFRAME_RANK = Object.freeze({ M15: 1, H1: 2, H4: 3, D1: 4, W1: 5 });

export const LIMITS = Object.freeze({
  maxSeries: 30,
  maxPeriod: 500,
  maxConditionDepth: 5,
  maxConditionNodes: 60,
  maxExits: 5,
  maxOffset: 100,
  maxNameLength: 80,
  maxTimeStopCandles: 2000,
});

const PRICE_FIELDS = ["open", "high", "low", "close"];
const PATTERNS = ["engulfing", "doji", "pin_bar"];
const COMPARISON_OPS = [">", ">=", "<", "<=", "crossesAbove", "crossesBelow"];

/**
 * Series types. Each lists its parameters: a [min, max] range for integers or
 * numbers, or an array of allowed strings. `outputs` names the selectable
 * line for multi-line indicators.
 */
export const SERIES_TYPES = Object.freeze({
  price: { params: { field: PRICE_FIELDS } },
  ema: { params: { period: [2, LIMITS.maxPeriod], source: PRICE_FIELDS } },
  sma: { params: { period: [2, LIMITS.maxPeriod], source: PRICE_FIELDS } },
  rsi: { params: { period: [2, 100] } },
  atr: { params: { period: [2, 100] } },
  macd: {
    params: {
      fast: [2, 100],
      slow: [3, 200],
      signal: [2, 100],
      output: ["line", "signal", "histogram"],
    },
  },
  stochastic: {
    params: { kPeriod: [2, 100], dPeriod: [1, 50], output: ["k", "d"] },
  },
  bollinger: {
    params: { period: [2, LIMITS.maxPeriod], stdDev: [0.5, 5], output: ["upper", "middle", "lower"] },
  },
  donchian: { params: { period: [2, LIMITS.maxPeriod], output: ["high", "low"] } },
  highest: { params: { period: [2, LIMITS.maxPeriod], source: PRICE_FIELDS } },
  lowest: { params: { period: [2, LIMITS.maxPeriod], source: PRICE_FIELDS } },
  swing: { params: { kind: ["high", "low"], strength: [1, 10], basis: ["body", "wick"] } },
  structureTrend: { params: { strength: [1, 10] } },
  pattern: { params: { pattern: PATTERNS, direction: ["bullish", "bearish"] } },
  // Internal bar strength: where the close sits in the candle's range, 0 (low) to 1 (high).
  ibs: { params: {} },
});

const REQUIRED_PARAMS = Object.freeze({
  price: ["field"],
  ema: ["period"],
  sma: ["period"],
  rsi: ["period"],
  atr: ["period"],
  macd: ["fast", "slow", "signal"],
  stochastic: ["kPeriod", "dPeriod"],
  bollinger: ["period", "stdDev"],
  donchian: ["period"],
  highest: ["period"],
  lowest: ["period"],
  swing: ["kind"],
  structureTrend: [],
  pattern: ["pattern", "direction"],
  ibs: [],
});

const ROOT_KEYS = ["meta", "entryTimeframe", "series", "entry", "stop", "target", "exits", "timeStopCandles", "filters", "risk"];
const SERIES_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function unknownKeys(value, allowed, path, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push({ path: `${path}.${key}`, message: `Unknown field "${key}".` });
  }
}

function checkNumber(value, [min, max], path, errors, { integer }) {
  if (!isFiniteNumber(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    errors.push({
      path,
      message: `Must be ${integer ? "a whole number" : "a number"} between ${min} and ${max}.`,
    });
    return false;
  }
  return true;
}

function validateSeries(series, entryTimeframe, errors, options = {}) {
  if (!isObject(series)) {
    errors.push({ path: "series", message: "series must be an object of named indicators." });
    return {};
  }
  const names = Object.keys(series);
  if (names.length > LIMITS.maxSeries) {
    errors.push({ path: "series", message: `At most ${LIMITS.maxSeries} series are allowed.` });
  }
  for (const name of names) {
    const path = `series.${name}`;
    const item = series[name];
    if (!SERIES_NAME.test(name)) {
      errors.push({ path, message: "Series names must start with a letter and use only letters, digits and underscores (32 max)." });
    }
    if (!isObject(item)) {
      errors.push({ path, message: "A series must be an object." });
      continue;
    }
    const spec = SERIES_TYPES[item.type];
    if (!spec) {
      errors.push({ path: `${path}.type`, message: `Unknown series type. Use one of: ${Object.keys(SERIES_TYPES).join(", ")}.` });
      continue;
    }
    unknownKeys(item, ["type", "timeframe", "market", ...Object.keys(spec.params)], path, errors);
    for (const required of REQUIRED_PARAMS[item.type]) {
      if (item[required] === undefined) errors.push({ path: `${path}.${required}`, message: "This setting is required." });
    }
    for (const [param, rule] of Object.entries(spec.params)) {
      const value = item[param];
      if (value === undefined) continue;
      if (Array.isArray(rule)) {
        if (typeof rule[0] === "string") {
          if (!rule.includes(value)) errors.push({ path: `${path}.${param}`, message: `Must be one of: ${rule.join(", ")}.` });
        } else {
          checkNumber(value, rule, `${path}.${param}`, errors, { integer: param !== "stdDev" });
        }
      }
    }
    if (item.type === "macd" && isFiniteNumber(item.fast) && isFiniteNumber(item.slow) && item.fast >= item.slow) {
      errors.push({ path: `${path}.fast`, message: "The fast period must be shorter than the slow period." });
    }
    if (item.market !== undefined) {
      if (!options.crossMarket) {
        errors.push({ path: `${path}.market`, message: "Signals from another market can be tested and saved, but not yet run live, shared or exported." });
      } else if (typeof item.market !== "string" || !CROSS_MARKETS.includes(item.market)) {
        errors.push({ path: `${path}.market`, message: `Must be one of: ${CROSS_MARKETS.join(", ")}.` });
      }
    }
    if (item.timeframe !== undefined) {
      if (!TIMEFRAMES.includes(item.timeframe)) {
        errors.push({ path: `${path}.timeframe`, message: `Must be one of: ${TIMEFRAMES.join(", ")}.` });
      } else if (entryTimeframe && TIMEFRAME_RANK[item.timeframe] < TIMEFRAME_RANK[entryTimeframe]) {
        errors.push({
          path: `${path}.timeframe`,
          message: `A series cannot use a timeframe shorter than the entry timeframe (${entryTimeframe}).`,
        });
      }
    }
  }
  return series;
}

function validateOperand(operand, series, path, errors) {
  if (isFiniteNumber(operand)) return;
  if (typeof operand === "string") {
    if (!Object.hasOwn(series, operand)) errors.push({ path, message: `Unknown series "${operand}".` });
    return;
  }
  if (isObject(operand)) {
    unknownKeys(operand, ["series", "offset"], path, errors);
    if (typeof operand.series !== "string" || !Object.hasOwn(series, operand.series)) {
      errors.push({ path: `${path}.series`, message: `Unknown series "${operand.series}".` });
    }
    if (operand.offset !== undefined) {
      checkNumber(operand.offset, [0, LIMITS.maxOffset], `${path}.offset`, errors, { integer: true });
    }
    return;
  }
  errors.push({ path, message: "An operand must be a number, a series name, or { series, offset }." });
}

function validateCondition(condition, series, path, errors, state, depth = 1) {
  state.nodes += 1;
  if (state.nodes > LIMITS.maxConditionNodes) {
    if (state.nodes === LIMITS.maxConditionNodes + 1) {
      errors.push({ path, message: `Too many conditions (limit ${LIMITS.maxConditionNodes} in total).` });
    }
    return;
  }
  if (depth > LIMITS.maxConditionDepth) {
    errors.push({ path, message: `Conditions can be nested at most ${LIMITS.maxConditionDepth} levels deep.` });
    return;
  }
  if (!isObject(condition)) {
    errors.push({ path, message: "A condition must be an object." });
    return;
  }
  if ("all" in condition || "any" in condition) {
    const key = "all" in condition ? "all" : "any";
    unknownKeys(condition, [key], path, errors);
    const children = condition[key];
    if (!Array.isArray(children) || children.length === 0) {
      errors.push({ path: `${path}.${key}`, message: `${key} needs a non-empty list of conditions.` });
      return;
    }
    children.forEach((child, index) =>
      validateCondition(child, series, `${path}.${key}[${index}]`, errors, state, depth + 1),
    );
    return;
  }
  if ("not" in condition) {
    unknownKeys(condition, ["not"], path, errors);
    validateCondition(condition.not, series, `${path}.not`, errors, state, depth + 1);
    return;
  }
  const op = condition.op;
  if (COMPARISON_OPS.includes(op)) {
    unknownKeys(condition, ["op", "left", "right"], path, errors);
    validateOperand(condition.left, series, `${path}.left`, errors);
    validateOperand(condition.right, series, `${path}.right`, errors);
    if (isFiniteNumber(condition.left) && isFiniteNumber(condition.right)) {
      errors.push({ path, message: "Compare a series to something; two plain numbers never change." });
    }
    return;
  }
  if (op === "between") {
    unknownKeys(condition, ["op", "value", "low", "high"], path, errors);
    validateOperand(condition.value, series, `${path}.value`, errors);
    validateOperand(condition.low, series, `${path}.low`, errors);
    validateOperand(condition.high, series, `${path}.high`, errors);
    return;
  }
  if (op === "rising" || op === "falling") {
    unknownKeys(condition, ["op", "series", "candles"], path, errors);
    if (typeof condition.series !== "string" || !Object.hasOwn(series, condition.series)) {
      errors.push({ path: `${path}.series`, message: `Unknown series "${condition.series}".` });
    }
    checkNumber(condition.candles, [1, 50], `${path}.candles`, errors, { integer: true });
    return;
  }
  errors.push({
    path: `${path}.op`,
    message: `Unknown condition. Use all, any, not, or an op of: ${[...COMPARISON_OPS, "between", "rising", "falling"].join(", ")}.`,
  });
}

/**
 * A series a "swing" stop may sit beyond: a confirmed swing point, or the
 * lowest low / highest high of recent candles (as in the official strategies).
 */
function isStopLevelSeries(item, kind) {
  if (!isObject(item)) return false;
  if (item.type === "swing") return item.kind === kind;
  // highest/lowest default to the candle high/low (see indicators.mjs).
  if (kind === "low") return item.type === "lowest" && (item.source ?? "low") === "low";
  return item.type === "highest" && (item.source ?? "high") === "high";
}

function validateStop(stop, series, entry, errors) {
  if (!isObject(stop)) {
    errors.push({ path: "stop", message: "A stop is required." });
    return;
  }
  const common = ["type", "maxStopAtr"];
  switch (stop.type) {
    case "atr":
      unknownKeys(stop, [...common, "multiple", "period"], "stop", errors);
      checkNumber(stop.multiple, [0.1, 20], "stop.multiple", errors, { integer: false });
      if (stop.period !== undefined) checkNumber(stop.period, [2, 100], "stop.period", errors, { integer: true });
      break;
    case "signalCandle":
      unknownKeys(stop, [...common, "bufferAtr"], "stop", errors);
      if (stop.bufferAtr !== undefined) checkNumber(stop.bufferAtr, [0, 5], "stop.bufferAtr", errors, { integer: false });
      break;
    case "swing":
      unknownKeys(stop, [...common, "longSeries", "shortSeries", "bufferAtr"], "stop", errors);
      for (const [side, key, kind] of [["long", "longSeries", "low"], ["short", "shortSeries", "high"]]) {
        const wanted = isObject(entry) && entry[side] !== undefined;
        const name = stop[key];
        if (name === undefined) {
          if (wanted) errors.push({ path: `stop.${key}`, message: `Name a swing ${kind} series for the ${side} side.` });
        } else if (typeof name !== "string" || !isStopLevelSeries(series[name], kind)) {
          errors.push({
            path: `stop.${key}`,
            message: `Must name a swing ${kind} series, or a ${kind === "low" ? "lowest low" : "highest high"} series.`,
          });
        }
      }
      if (stop.bufferAtr !== undefined) checkNumber(stop.bufferAtr, [0, 5], "stop.bufferAtr", errors, { integer: false });
      break;
    case "pips":
      unknownKeys(stop, [...common, "pips"], "stop", errors);
      checkNumber(stop.pips, [1, 1000], "stop.pips", errors, { integer: false });
      break;
    case "points":
      // Wider range than pips: index, crypto and stock stops run to thousands of points.
      unknownKeys(stop, [...common, "points"], "stop", errors);
      checkNumber(stop.points, [0.1, 100_000], "stop.points", errors, { integer: false });
      break;
    default:
      errors.push({ path: "stop.type", message: "Must be one of: atr, signalCandle, swing, pips, points." });
  }
  if (stop.maxStopAtr !== undefined) checkNumber(stop.maxStopAtr, [0.1, 20], "stop.maxStopAtr", errors, { integer: false });
}

function validateTarget(target, series, entry, errors) {
  if (!isObject(target)) {
    errors.push({ path: "target", message: "A target is required (use { type: \"none\" } for exits only)." });
    return;
  }
  switch (target.type) {
    case "rr":
      unknownKeys(target, ["type", "r"], "target", errors);
      checkNumber(target.r, [0.2, 20], "target.r", errors, { integer: false });
      break;
    case "atr":
      unknownKeys(target, ["type", "multiple"], "target", errors);
      checkNumber(target.multiple, [0.1, 50], "target.multiple", errors, { integer: false });
      break;
    case "level":
      unknownKeys(target, ["type", "longSeries", "shortSeries"], "target", errors);
      for (const [side, key] of [["long", "longSeries"], ["short", "shortSeries"]]) {
        const wanted = isObject(entry) && entry[side] !== undefined;
        const name = target[key];
        if (name === undefined) {
          if (wanted) errors.push({ path: `target.${key}`, message: `Name the level to aim for on the ${side} side.` });
        } else if (typeof name !== "string" || !Object.hasOwn(series, name)) {
          errors.push({ path: `target.${key}`, message: `Unknown series "${name}".` });
        }
      }
      break;
    case "none":
      unknownKeys(target, ["type"], "target", errors);
      break;
    default:
      errors.push({ path: "target.type", message: "Must be one of: rr, atr, level, none." });
  }
}

function validateNewsFilter(news, errors) {
  if (!isObject(news)) {
    errors.push({ path: "filters.avoidNews", message: "avoidNews must be an object." });
    return;
  }
  unknownKeys(news, ["events", "minutesBefore", "minutesAfter"], "filters.avoidNews", errors);
  const ids = Object.keys(NEWS_EVENTS);
  if (!Array.isArray(news.events) || news.events.length === 0 || news.events.length > ids.length || new Set(news.events).size !== news.events.length || !news.events.every((id) => ids.includes(id))) {
    errors.push({ path: "filters.avoidNews.events", message: `events needs one or more different releases from: ${ids.join(", ")}.` });
  }
  checkNumber(news.minutesBefore, [0, NEWS_MAX_MINUTES], "filters.avoidNews.minutesBefore", errors, { integer: true });
  checkNumber(news.minutesAfter, [0, NEWS_MAX_MINUTES], "filters.avoidNews.minutesAfter", errors, { integer: true });
}

function validateFilters(filters, errors) {
  if (!isObject(filters)) {
    errors.push({ path: "filters", message: "filters must be an object." });
    return;
  }
  unknownKeys(filters, ["sessions", "days", "minRewardRisk", "avoidWeekendHold", "avoidOpenGapMinutes", "avoidNews", "confirmCandles"], "filters", errors);
  if (filters.avoidNews !== undefined) validateNewsFilter(filters.avoidNews, errors);
  if (filters.confirmCandles !== undefined) {
    checkNumber(filters.confirmCandles, [1, 10], "filters.confirmCandles", errors, { integer: true });
  }
  if (filters.avoidWeekendHold !== undefined && typeof filters.avoidWeekendHold !== "boolean") {
    errors.push({ path: "filters.avoidWeekendHold", message: "avoidWeekendHold must be true or false." });
  }
  if (filters.avoidOpenGapMinutes !== undefined) {
    checkNumber(filters.avoidOpenGapMinutes, [15, 240], "filters.avoidOpenGapMinutes", errors, { integer: true });
  }
  if (filters.sessions !== undefined) {
    if (!Array.isArray(filters.sessions) || filters.sessions.length === 0 || filters.sessions.length > 4) {
      errors.push({ path: "filters.sessions", message: "sessions needs 1 to 4 UTC windows." });
    } else {
      filters.sessions.forEach((session, index) => {
        const path = `filters.sessions[${index}]`;
        if (!isObject(session)) {
          errors.push({ path, message: "A session must be { startHour, endHour }." });
          return;
        }
        unknownKeys(session, ["startHour", "endHour"], path, errors);
        checkNumber(session.startHour, [0, 23], `${path}.startHour`, errors, { integer: true });
        checkNumber(session.endHour, [1, 24], `${path}.endHour`, errors, { integer: true });
      });
    }
  }
  if (filters.days !== undefined) {
    const ok =
      Array.isArray(filters.days) &&
      filters.days.length > 0 &&
      filters.days.length <= 7 &&
      filters.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) &&
      new Set(filters.days).size === filters.days.length;
    if (!ok) errors.push({ path: "filters.days", message: "days must be unique numbers 0 (Sunday) to 6 (Saturday)." });
  }
  if (filters.minRewardRisk !== undefined) {
    checkNumber(filters.minRewardRisk, [0.1, 20], "filters.minRewardRisk", errors, { integer: false });
  }
}

function validateRisk(risk, errors) {
  if (!isObject(risk)) {
    errors.push({ path: "risk", message: "risk must be an object." });
    return;
  }
  unknownKeys(risk, ["riskPercent", "maxDailyLosses"], "risk", errors);
  if (risk.riskPercent !== undefined) checkNumber(risk.riskPercent, [0.1, 5], "risk.riskPercent", errors, { integer: false });
  if (risk.maxDailyLosses !== undefined) checkNumber(risk.maxDailyLosses, [1, 20], "risk.maxDailyLosses", errors, { integer: true });
}

/**
 * Validates a strategy definition. Never throws on bad input.
 * Returns { valid, errors: [{ path, message }], definition } where `definition`
 * is the input with defaults filled in (only when valid).
 */
export function validateStrategy(input, options = {}) {
  const errors = [];
  if (!isObject(input)) {
    return { valid: false, errors: [{ path: "", message: "A strategy must be an object." }], definition: null };
  }
  unknownKeys(input, ROOT_KEYS, "", errors);

  if (!isObject(input.meta)) {
    errors.push({ path: "meta", message: "meta with a name is required." });
  } else {
    unknownKeys(input.meta, ["name", "description"], "meta", errors);
    if (typeof input.meta.name !== "string" || input.meta.name.trim().length === 0 || input.meta.name.length > LIMITS.maxNameLength) {
      errors.push({ path: "meta.name", message: `A name of 1 to ${LIMITS.maxNameLength} characters is required.` });
    }
    if (input.meta.description !== undefined && (typeof input.meta.description !== "string" || input.meta.description.length > 1000)) {
      errors.push({ path: "meta.description", message: "The description must be text of up to 1000 characters." });
    }
  }

  const entryTimeframe = ENTRY_TIMEFRAMES.includes(input.entryTimeframe) ? input.entryTimeframe : null;
  if (!entryTimeframe) {
    errors.push({ path: "entryTimeframe", message: `Must be one of: ${ENTRY_TIMEFRAMES.join(", ")}.` });
  }

  const series = validateSeries(input.series, entryTimeframe, errors, options);

  if (!isObject(input.entry)) {
    errors.push({ path: "entry", message: "entry needs a long and/or short condition." });
  } else {
    unknownKeys(input.entry, ["long", "short"], "entry", errors);
    if (input.entry.long === undefined && input.entry.short === undefined) {
      errors.push({ path: "entry", message: "Define at least one of entry.long or entry.short." });
    }
    for (const side of ["long", "short"]) {
      if (input.entry[side] !== undefined) {
        validateCondition(input.entry[side], series, `entry.${side}`, errors, { nodes: 0 });
      }
    }
  }

  validateStop(input.stop, series, input.entry, errors);
  validateTarget(input.target, series, input.entry, errors);

  if (input.exits !== undefined) {
    if (!isObject(input.exits)) {
      errors.push({ path: "exits", message: "exits must be { long?: [...], short?: [...] }." });
    } else {
      unknownKeys(input.exits, ["long", "short"], "exits", errors);
      for (const side of ["long", "short"]) {
        const list = input.exits[side];
        if (list === undefined) continue;
        if (!Array.isArray(list) || list.length > LIMITS.maxExits) {
          errors.push({ path: `exits.${side}`, message: `Must be a list of up to ${LIMITS.maxExits} conditions.` });
          continue;
        }
        list.forEach((exit, index) =>
          validateCondition(exit, series, `exits.${side}[${index}]`, errors, { nodes: 0 }),
        );
      }
    }
  }
  if (input.timeStopCandles !== undefined) {
    checkNumber(input.timeStopCandles, [1, LIMITS.maxTimeStopCandles], "timeStopCandles", errors, { integer: true });
  }
  if (input.filters !== undefined) validateFilters(input.filters, errors);
  // A daily candle has no time of day: hour filters cannot apply to it.
  if (entryTimeframe === "D1" && isObject(input.filters)) {
    if (input.filters.sessions !== undefined) errors.push({ path: "filters.sessions", message: "Trading hours do not apply to a strategy that enters on daily candles." });
    if (input.filters.avoidOpenGapMinutes !== undefined) errors.push({ path: "filters.avoidOpenGapMinutes", message: "Waiting after the open does not apply to a strategy that enters on daily candles." });
    if (input.filters.avoidNews !== undefined) errors.push({ path: "filters.avoidNews", message: "Staying out around releases does not apply to a strategy that enters on daily candles." });
  }
  if (input.risk !== undefined) validateRisk(input.risk, errors);

  // A strategy with no target and nothing that can close a trade early would
  // hold every trade until the stop is hit.
  if (
    isObject(input.target) &&
    input.target.type === "none" &&
    !(isObject(input.exits) &&
      ((Array.isArray(input.exits.long) && input.exits.long.length > 0) ||
        (Array.isArray(input.exits.short) && input.exits.short.length > 0))) &&
    input.timeStopCandles === undefined
  ) {
    errors.push({
      path: "target",
      message: "With no target, add an exit condition or a time stop so trades can close.",
    });
  }

  if (errors.length > 0) return { valid: false, errors, definition: null };

  const definition = {
    ...input,
    meta: { ...input.meta, name: input.meta.name.trim() },
    exits: { long: [], short: [], ...(input.exits ?? {}) },
    filters: { ...(input.filters ?? {}) },
    risk: { riskPercent: 1, maxDailyLosses: undefined, ...(input.risk ?? {}) },
  };
  if (definition.risk.maxDailyLosses === undefined) delete definition.risk.maxDailyLosses;
  return { valid: true, errors: [], definition };
}

/** Throws a readable error when a definition is invalid. */
export function assertValidStrategy(input, options = {}) {
  const result = validateStrategy(input, options);
  if (!result.valid) {
    const first = result.errors.slice(0, 3).map((error) => `${error.path || "strategy"}: ${error.message}`);
    throw new Error(`Invalid strategy definition. ${first.join(" ")}`);
  }
  return result.definition;
}

/** Stable text for hashing a definition (sorted keys, no whitespace). */
export function canonicalizeStrategy(definition) {
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (isObject(value)) {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])]));
    }
    return value;
  };
  return JSON.stringify(sort(definition));
}

/**
 * The longest history, in candles of its own timeframe, that any series needs
 * before it produces a value. The engine uses this to size warm-up periods.
 */
export function seriesWarmupCandles(series) {
  const periods = {
    price: () => 1,
    ema: (s) => s.period,
    sma: (s) => s.period,
    rsi: (s) => s.period + 1,
    atr: (s) => s.period + 1,
    macd: (s) => s.slow + s.signal,
    stochastic: (s) => s.kPeriod + s.dPeriod,
    bollinger: (s) => s.period,
    donchian: (s) => s.period,
    highest: (s) => s.period,
    lowest: (s) => s.period,
    swing: (s) => (s.strength ?? 2) * 2 + 1,
    structureTrend: (s) => ((s.strength ?? 2) * 2 + 1) * 8,
    pattern: () => 2,
    ibs: () => 1,
  };
  return Object.fromEntries(
    Object.entries(series).map(([name, item]) => [name, periods[item.type](item)]),
  );
}

/**
 * The other markets a strategy reads. `needsEntry` is true when any of that
 * market's series needs its entry-timeframe candles (no timeframe, an intraday
 * one, or any series when the strategy enters on daily candles); otherwise its
 * daily candles are enough.
 */
export function marketsUsed(definition) {
  const used = new Map();
  for (const item of Object.values(definition?.series ?? {})) {
    if (!item || typeof item.market !== "string") continue;
    const dailyOnly = item.timeframe === "D1" || item.timeframe === "W1";
    const needsEntry = definition.entryTimeframe === "D1" || !dailyOnly;
    const current = used.get(item.market) ?? { market: item.market, needsEntry: false };
    current.needsEntry = current.needsEntry || needsEntry;
    used.set(item.market, current);
  }
  return [...used.values()];
}
