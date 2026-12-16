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
import { describeCondition } from "./describe.mjs";
import { atrSeries, computeSeries } from "./indicators.mjs";
import { getInstrument } from "../instruments/registry.mjs";
import { newsBlackout } from "./news-windows.mjs";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ENTRY_MS = { M15: 15 * MINUTE, H1: HOUR, H4: 4 * HOUR, D1: DAY };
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
function buildTimeframe(timeframe, entryTimeframe, entryCandles, givenDailyCandles) {
  const entryMs = ENTRY_MS[entryTimeframe];
  // A strategy that enters on daily candles builds its weekly series from them.
  const dailyCandles = entryTimeframe === "D1" ? entryCandles : givenDailyCandles;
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
  // Compiling accepts other-market series; prepare() then needs their candles.
  const definition = assertValidStrategy(input, { crossMarket: true });
  const entryTimeframe = definition.entryTimeframe;
  const entryMs = ENTRY_MS[entryTimeframe];
  const seriesNames = Object.keys(definition.series);

  function prepare({ entryCandles, dailyCandles = [], pipSize = 0.0001, marketCandles = {} }) {
    const frames = new Map();
    const getFrame = (timeframe, market) => {
      const key = market ? `${market}|${timeframe}` : timeframe;
      if (!frames.has(key)) {
        if (!market) {
          frames.set(key, buildTimeframe(timeframe, entryTimeframe, entryCandles, dailyCandles));
        } else {
          // Another market: its own candles, lined up to the traded market's
          // candles by the moment each one closed (never by position).
          const other = marketCandles[market];
          if (!other || !Array.isArray(other.entry) || other.entry.length === 0) {
            throw new Error(`This strategy uses ${market}, so ${market} candles are required.`);
          }
          const frame = buildTimeframe(timeframe, entryTimeframe, other.entry, other.daily ?? []);
          frames.set(key, { ...frame, same: false });
        }
      }
      return frames.get(key);
    };

    const computed = new Map();
    for (const name of seriesNames) {
      const item = definition.series[name];
      const frame = getFrame(item.timeframe ?? entryTimeframe, item.market);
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

    /** A cross happening exactly at entry candle i (compared with candle i - 1). */
    function crossAt(condition, i) {
      if (i < 1) return false;
      const left = operandValue(condition.left, i);
      const right = operandValue(condition.right, i);
      const leftBefore = operandValue(condition.left, i - 1);
      const rightBefore = operandValue(condition.right, i - 1);
      if ([left, right, leftBefore, rightBefore].some((value) => value === null)) return false;
      return condition.op === "crossesAbove"
        ? leftBefore <= rightBefore && left > right
        : leftBefore >= rightBefore && left < right;
    }

    /**
     * Whether a condition holds at entry candle i. `windowStart` is set only
     * while confirming a signal (filters.confirmCandles): then a cross counts
     * as holding if it happened at or after the window's first candle and the
     * two lines are still on the crossed side at i. Without a window, a cross
     * counts only on the candle where it happens.
     */
    function evaluate(condition, i, windowStart = null) {
      if ("all" in condition) return condition.all.every((child) => evaluate(child, i, windowStart));
      if ("any" in condition) return condition.any.some((child) => evaluate(child, i, windowStart));
      if ("not" in condition) return !evaluate(condition.not, i, windowStart);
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
          // A cross is an event on ONE entry candle: "before" is the previous
          // entry candle, not one step back on each series' own timeframe.
          // Otherwise a daily cross would stay "true" on every hourly candle
          // of that day, and a trade could enter hours later when the last
          // other rule turned true. Every rule is judged at the entry candle.
          if (windowStart === null || windowStart >= i) return crossAt(condition, i);
          // Confirming: it crossed within the window and is still on that side.
          const left = operandValue(condition.left, i);
          const right = operandValue(condition.right, i);
          if (left === null || right === null) return false;
          if (condition.op === "crossesAbove" ? !(left > right) : !(left < right)) return false;
          for (let m = windowStart; m <= i; m += 1) if (crossAt(condition, m)) return true;
          return false;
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

    const inNews = definition.filters.avoidNews ? newsBlackout(definition.filters.avoidNews) : null;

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
      if (inNews && inNews(timeOf(entryCandles[i]) + entryMs)) return false;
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

      const long = sideHolds(definition.entry.long, i);
      const short = sideHolds(definition.entry.short, i);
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

    /** Why candle i's filters block a trade, in words, or null when they pass. Mirrors passesFilters. */
    function filterBlock(i) {
      const { sessions, days } = definition.filters;
      const date = new Date(timeOf(entryCandles[i]));
      if (days && !days.includes(date.getUTCDay())) return "It does not trade on this day of the week.";
      if (sessions && !sessions.some((session) => inSession(date.getUTCHours(), session))) return "Outside the hours it trades.";
      if (sessionStart && i > 0) {
        const minutesSinceOpen = (timeOf(entryCandles[i]) + entryMs - sessionStart[i]) / MINUTE;
        if (sessionStart[i] !== timeOf(entryCandles[0]) && minutesSinceOpen <= openGapMinutes) return "Too soon after the market opened.";
      }
      if (inNews && inNews(timeOf(entryCandles[i]) + entryMs)) return "Too close to the usual time of a major data release.";
      return null;
    }

    const confirmCandles = definition.filters.confirmCandles ?? 0;

    /**
     * Whether one side's entry rule gives a signal at candle i. With
     * confirmation (filters.confirmCandles = N), the rule must hold on the
     * candle where the setup appeared (i - N) and on every candle after it up
     * to i, so the trade enters N candles later, only if the setup survived.
     * Off by default: the rule is judged on candle i alone.
     */
    function sideHolds(condition, i) {
      if (!condition) return false;
      if (confirmCandles <= 0) return evaluate(condition, i);
      const start = i - confirmCandles;
      if (start < 0) return false;
      for (let k = start; k <= i; k += 1) if (!evaluate(condition, k, start)) return false;
      return true;
    }

    /** Each part of one side's entry rule with whether it held at candle i. */
    function sideChecks(condition, i) {
      if (!condition) return [];
      const parts = "all" in condition ? condition.all : [condition];
      return parts.map((part) => ({ rule: describeCondition(part, definition.series), met: evaluate(part, i) }));
    }

    /**
     * The same decision as entry(i), step by step, for people: the signal (or
     * null), the first thing that stopped a trade, and each entry rule with
     * whether it held. Slower than entry(); used for the newest candle only.
     */
    function explain(i) {
      const none = (blockedBy, extra = {}) => ({ signal: null, blockedBy, long: [], short: [], ...extra });
      if (i < 0 || i >= entryCandles.length) return none("No closed candle to check yet.");
      const atr14 = entryAtr(14)[i];
      if (atr14 === null || !(atr14 > 0)) return none("Not enough price history for its indicators yet.");
      const checks = { long: sideChecks(definition.entry.long, i), short: sideChecks(definition.entry.short, i) };
      const filtered = filterBlock(i);
      if (filtered) return none(filtered, checks);

      const long = sideHolds(definition.entry.long, i);
      const short = sideHolds(definition.entry.short, i);
      if (!long && !short) {
        const metNow = (definition.entry.long && evaluate(definition.entry.long, i)) || (definition.entry.short && evaluate(definition.entry.short, i));
        if (confirmCandles > 0 && metNow) {
          return none(`Its entry rules hold, but it waits for them to hold for ${confirmCandles} more candle${confirmCandles === 1 ? "" : "s"} to confirm.`, checks);
        }
        return none("Its entry rules are not all met.", checks);
      }
      if (long && short) return none("Its long and short rules both held, which cancel out.", checks);

      const signal = entry(i);
      if (signal) return { signal, blockedBy: null, ...checks };
      // The rules held but the trade's levels did not pass: say which check.
      const isBuy = long;
      const close = entryCandles[i].close;
      const stopLoss = stopLevel(i, isBuy, atr14);
      if (stopLoss === null || !(isBuy ? stopLoss < close : stopLoss > close)) return none("The rules held, but a valid stop could not be placed.", checks);
      const risk = Math.abs(close - stopLoss);
      if (definition.stop.maxStopAtr !== undefined && risk > definition.stop.maxStopAtr * atr14) {
        return none(`The rules held, but the stop would be wider than ${definition.stop.maxStopAtr} ATR.`, checks);
      }
      const takeProfit = targetLevel(i, isBuy, risk, atr14);
      if (takeProfit !== null && !(isBuy ? takeProfit > close : takeProfit < close)) return none("The rules held, but the target is already behind the price.", checks);
      return none(`The rules held, but the reward is below ${definition.filters.minRewardRisk}× the risk.`, checks);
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
      explain,
      exit,
      timeStopCandles: definition.timeStopCandles ?? null,
      avoidWeekendHold: definition.filters.avoidWeekendHold === true,
      riskPercent: definition.risk.riskPercent,
      maxDailyLosses: definition.risk.maxDailyLosses ?? null,
    };
  }

  return { definition, entryTimeframe, entryMs, prepare };
}
