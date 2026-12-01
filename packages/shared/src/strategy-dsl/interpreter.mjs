// Strategy interpreter.
//
// compileStrategy(definition) validates a definition and returns a compiled
// strategy. compiled.prepare({ entryCandles, dailyCandles }) computes every
// series once and returns a "prepared" object the backtest engine queries per
// candle: prepared.entry(i) and prepared.exit(i, direction).
//
// No look-ahead: higher-timeframe values are only used from the moment their
// candle had closed, and every indicator is causal (see indicators.mjs).
import { assertValidStrategy } from "./schema.mjs";
import { atrSeries, computeSeries } from "./indicators.mjs";
import { getInstrument } from "../instruments/registry.mjs";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ENTRY_MS = { M15: 15 * MINUTE, H1: HOUR, H4: 4 * HOUR };
const BUCKET_MS = { M15: 15 * MINUTE, H1: HOUR, H4: 4 * HOUR };

const timeOf = (candle) => Date.parse(candle.time);

/** One point for the symbol, from the instrument registry (FX fallback for unknown symbols). */
export function defaultPipSize(symbol) {
  const instrument = getInstrument(symbol);
  if (instrument) return instrument.pipSize;
  return String(symbol ?? "").endsWith("JPY") ? 0.01 : 0.0001;
}

/**
 * Candles for a series timeframe, each with the moment it became known
 * (availableAt). Intraday and weekly candles are built from the entry or
 * daily candles; the final incomplete candle is dropped.
 */
function buildTimeframe(timeframe, entryTimeframe, entryCandles, dailyCandles) {
  const entryMs = ENTRY_MS[entryTimeframe];
  if (timeframe === entryTimeframe) {
    return { candles: entryCandles, availableAt: entryCandles.map((candle) => timeOf(candle) + entryMs), same: true };
  }
  if (timeframe === "D1") {
    if (!Array.isArray(dailyCandles) || dailyCandles.length === 0) {
      throw new Error("This strategy uses daily series, so daily candles are required.");
    }
    return { candles: dailyCandles, availableAt: dailyCandles.map((candle) => timeOf(candle) + DAY), same: false };
  }
  if (timeframe === "W1") {
    if (!Array.isArray(dailyCandles) || dailyCandles.length === 0) {
      throw new Error("This strategy uses weekly series, so daily candles are required.");
    }
    const weeks = [];
    for (const candle of dailyCandles) {
      const time = timeOf(candle);
      const date = new Date(time);
      const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - date.getUTCDay());
      const last = weeks.at(-1);
      if (!last || last.start !== start) {
        weeks.push({ start, lastMs: time, open: candle.open, high: candle.high, low: candle.low, close: candle.close });
      } else {
        last.high = Math.max(last.high, candle.high);
        last.low = Math.min(last.low, candle.low);
        last.close = candle.close;
        last.lastMs = time;
      }
    }
    const lastWeek = weeks.at(-1);
    // A week is complete once its Friday candle exists.
    if (lastWeek && lastWeek.lastMs < lastWeek.start + 5 * DAY) weeks.pop();
    return {
      candles: weeks.map((week) => ({
        time: new Date(week.start).toISOString(),
        open: week.open,
        high: week.high,
        low: week.low,
        close: week.close,
      })),
      availableAt: weeks.map((week) => week.lastMs + DAY),
      same: false,
    };
  }
  const bucketMs = BUCKET_MS[timeframe];
  const buckets = [];
  for (const candle of entryCandles) {
    const time = timeOf(candle);
    const start = Math.floor(time / bucketMs) * bucketMs;
    const last = buckets.at(-1);
    if (!last || last.start !== start) {
      buckets.push({ start, lastMs: time, open: candle.open, high: candle.high, low: candle.low, close: candle.close });
    } else {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.lastMs = time;
    }
  }
  const lastBucket = buckets.at(-1);
  if (lastBucket && lastBucket.lastMs + entryMs < lastBucket.start + bucketMs) buckets.pop();
  return {
    candles: buckets.map((bucket) => ({
      time: new Date(bucket.start).toISOString(),
      open: bucket.open,
      high: bucket.high,
      low: bucket.low,
      close: bucket.close,
    })),
    availableAt: buckets.map((bucket) => bucket.lastMs + entryMs),
    same: false,
  };
}

/** For each entry candle, the index of the latest series candle known by its close. */
function alignToEntry(availableAt, entryCandles, entryMs) {
  const map = new Array(entryCandles.length);
  let pointer = -1;
  for (let index = 0; index < entryCandles.length; index += 1) {
    const closeMs = timeOf(entryCandles[index]) + entryMs;
    while (pointer + 1 < availableAt.length && availableAt[pointer + 1] <= closeMs) pointer += 1;
    map[index] = pointer;
  }
  return map;
}

function inSession(hour, session) {
  return session.startHour <= session.endHour
    ? hour >= session.startHour && hour < session.endHour
    : hour >= session.startHour || hour < session.endHour;
}

export function compileStrategy(input) {
  const definition = assertValidStrategy(input);
  const entryTimeframe = definition.entryTimeframe;
  const entryMs = ENTRY_MS[entryTimeframe];
  const seriesNames = Object.keys(definition.series);

  function prepare({ entryCandles, dailyCandles = [], pipSize = 0.0001 }) {
    const frames = new Map();
    const getFrame = (timeframe) => {
      if (!frames.has(timeframe)) frames.set(timeframe, buildTimeframe(timeframe, entryTimeframe, entryCandles, dailyCandles));
      return frames.get(timeframe);
    };

    const computed = new Map();
    for (const name of seriesNames) {
      const item = definition.series[name];
      const frame = getFrame(item.timeframe ?? entryTimeframe);
      computed.set(name, {
        values: computeSeries(item, frame.candles),
        index: frame.same ? null : alignToEntry(frame.availableAt, entryCandles, entryMs),
      });
    }

    const atrCache = new Map();
    const entryAtr = (period) => {
      if (!atrCache.has(period)) atrCache.set(period, atrSeries(entryCandles, period));
      return atrCache.get(period);
    };

    /** Series value at entry candle i, `offset` candles of that series back. */
    function seriesValue(name, i, offset = 0) {
      const entry = computed.get(name);
      const position = (entry.index ? entry.index[i] : i) - offset;
      if (position < 0) return null;
      return entry.values[position] ?? null;
    }

    function operandValue(operand, i, extraOffset = 0) {
      if (typeof operand === "number") return operand;
      if (typeof operand === "string") return seriesValue(operand, i, extraOffset);
      return seriesValue(operand.series, i, (operand.offset ?? 0) + extraOffset);
    }

    function evaluate(condition, i) {
      if ("all" in condition) return condition.all.every((child) => evaluate(child, i));
      if ("any" in condition) return condition.any.some((child) => evaluate(child, i));
      if ("not" in condition) return !evaluate(condition.not, i);
      switch (condition.op) {
        case "between": {
          const value = operandValue(condition.value, i);
          const low = operandValue(condition.low, i);
          const high = operandValue(condition.high, i);
          return value !== null && low !== null && high !== null && value >= low && value <= high;
        }
        case "rising":
        case "falling": {
          for (let step = 0; step < condition.candles; step += 1) {
            const newer = seriesValue(condition.series, i, step);
            const older = seriesValue(condition.series, i, step + 1);
            if (newer === null || older === null) return false;
            if (condition.op === "rising" ? !(newer > older) : !(newer < older)) return false;
          }
          return true;
        }
        case "crossesAbove":
        case "crossesBelow": {
          const left = operandValue(condition.left, i);
          const right = operandValue(condition.right, i);
          const leftBefore = operandValue(condition.left, i, 1);
          const rightBefore = operandValue(condition.right, i, 1);
          if ([left, right, leftBefore, rightBefore].some((value) => value === null)) return false;
          return condition.op === "crossesAbove"
            ? leftBefore <= rightBefore && left > right
            : leftBefore >= rightBefore && left < right;
        }
        default: {
          const left = operandValue(condition.left, i);
          const right = operandValue(condition.right, i);
          if (left === null || right === null) return false;
          if (condition.op === ">") return left > right;
          if (condition.op === ">=") return left >= right;
          if (condition.op === "<") return left < right;
          return left <= right;
        }
      }
    }

    // Start time of the trading session each candle belongs to: a gap of more
    // than one and a half candles between neighbours means the market was shut.
    const openGapMinutes = definition.filters.avoidOpenGapMinutes;
    const sessionStart = openGapMinutes === undefined ? null : new Array(entryCandles.length);
    if (sessionStart) {
      for (let index = 0; index < entryCandles.length; index += 1) {
        const time = timeOf(entryCandles[index]);
        const gap = index === 0 ? Infinity : time - timeOf(entryCandles[index - 1]);
        sessionStart[index] = gap > entryMs * 1.5 ? time : sessionStart[index - 1];
      }
    }

    function passesFilters(i) {
      const { sessions, days } = definition.filters;
      const date = new Date(timeOf(entryCandles[i]));
      if (days && !days.includes(date.getUTCDay())) return false;
      if (sessions && !sessions.some((session) => inSession(date.getUTCHours(), session))) return false;
      if (sessionStart && i > 0) {
        // The signal candle's close is when the trade decision is made.
        const minutesSinceOpen = (timeOf(entryCandles[i]) + entryMs - sessionStart[i]) / MINUTE;
        if (sessionStart[i] !== timeOf(entryCandles[0]) && minutesSinceOpen <= openGapMinutes) return false;
      }
      return true;
    }

    /** Stop level for a trade at the signal candle's close, or null if unusable. */
    function stopLevel(i, isBuy, atr14) {
      const candle = entryCandles[i];
      const { stop } = definition;
      const buffer = (stop.bufferAtr ?? 0) * atr14;
      switch (stop.type) {
        case "atr": {
          const atr = entryAtr(stop.period ?? 14)[i];
          if (atr === null) return null;
          return isBuy ? candle.close - stop.multiple * atr : candle.close + stop.multiple * atr;
        }
        case "signalCandle":
          return isBuy ? candle.low - buffer : candle.high + buffer;
        case "swing": {
          const name = isBuy ? stop.longSeries : stop.shortSeries;
          const level = name ? seriesValue(name, i) : null;
          if (level === null) return null;
          return isBuy ? level - buffer : level + buffer;
        }
        default: {
          // "pips" and "points" are the same distance in instrument points.
          const distance = (stop.type === "points" ? stop.points : stop.pips) * pipSize;
          return isBuy ? candle.close - distance : candle.close + distance;
        }
      }
    }

    function targetLevel(i, isBuy, risk, atr14) {
      const candle = entryCandles[i];
      const { target } = definition;
      switch (target.type) {
        case "rr":
          return isBuy ? candle.close + target.r * risk : candle.close - target.r * risk;
        case "atr":
          return isBuy ? candle.close + target.multiple * atr14 : candle.close - target.multiple * atr14;
        case "level": {
          const name = isBuy ? target.longSeries : target.shortSeries;
          return name ? seriesValue(name, i) : null;
        }
        default:
          return null;
      }
    }

    /**
     * Entry signal for the candle that closed at index i, or null. Levels are
     * measured from that candle's close; the engine fills at the next open.
     */
    function entry(i) {
      if (i < 0 || i >= entryCandles.length) return null;
      const atr14 = entryAtr(14)[i];
      if (atr14 === null || !(atr14 > 0) || !passesFilters(i)) return null;

      const long = definition.entry.long ? evaluate(definition.entry.long, i) : false;
      const short = definition.entry.short ? evaluate(definition.entry.short, i) : false;
      // Both sides firing on one candle is contradictory, so take neither.
      if (long === short) return null;
      const isBuy = long;

      const close = entryCandles[i].close;
      const stopLoss = stopLevel(i, isBuy, atr14);
      if (stopLoss === null || !(isBuy ? stopLoss < close : stopLoss > close)) return null;
      const risk = Math.abs(close - stopLoss);
      if (definition.stop.maxStopAtr !== undefined && risk > definition.stop.maxStopAtr * atr14) return null;

      const takeProfit = targetLevel(i, isBuy, risk, atr14);
      if (takeProfit !== null && !(isBuy ? takeProfit > close : takeProfit < close)) return null;
      const riskReward = takeProfit === null ? null : Math.abs(takeProfit - close) / risk;
      const minimum = definition.filters.minRewardRisk;
      if (minimum !== undefined && riskReward !== null && riskReward < minimum) return null;

      return {
        direction: isBuy ? "BUY" : "SELL",
        signalIndex: i,
        signalTime: entryCandles[i].time,
        entryReference: close,
        stopLoss,
        takeProfit,
        riskReward,
      };
    }

    /** True when an open trade should be closed at candle i's close. */
    function exit(i, direction) {
      const rules = definition.exits[direction === "BUY" ? "long" : "short"] ?? [];
      return rules.some((rule) => evaluate(rule, i));
    }

    return {
      length: entryCandles.length,
      entryCandles,
      seriesValue,
      entry,
      exit,
      timeStopCandles: definition.timeStopCandles ?? null,
      avoidWeekendHold: definition.filters.avoidWeekendHold === true,
      riskPercent: definition.risk.riskPercent,
      maxDailyLosses: definition.risk.maxDailyLosses ?? null,
    };
  }

  return { definition, entryTimeframe, entryMs, prepare };
}
