// The guided builder: six plain questions, no AI. Each answer adds a block of
// rules, and the result is a complete, valid definition with buys and sells
// mirrored. Every combination of answers is checked in tests.

export const GUIDED_STEPS = Object.freeze([
  {
    id: "timeframe",
    title: "Which chart do you take entries on?",
    options: [
      { id: "M15", label: "15-minute", hint: "Day trading; many signals, higher costs per trade." },
      { id: "H1", label: "1-hour", hint: "Intraday to multi-day swings. A good default." },
      { id: "H4", label: "4-hour", hint: "Swing trading; fewer, larger moves." },
      { id: "D1", label: "Daily", hint: "Position trading; few trades, held for days or weeks." },
    ],
  },
  {
    id: "trend",
    title: "How do you decide the trend?",
    options: [
      { id: "none", label: "I don't use a trend filter", hint: "Trade both directions whenever the entry appears." },
      { id: "dailyEma200", label: "Daily price above / below the 200 EMA", hint: "The classic long-term trend line." },
      { id: "dailyEmaStack", label: "Daily 50 EMA above / below the 200 EMA", hint: "Both averages agree; slower to flip." },
      { id: "dailyStructure", label: "Daily higher highs and higher lows", hint: "Market structure instead of averages." },
    ],
  },
  {
    id: "entry",
    title: "What triggers an entry?",
    options: [
      { id: "pullback", label: "A pullback to the 20 EMA that closes back beyond it", hint: "Buy dips in an uptrend, sell rallies in a downtrend." },
      { id: "emaCross", label: "Price closes across the 50 EMA", hint: "A momentum break of a medium-term average." },
      { id: "rsiReversal", label: "RSI leaves oversold / overbought", hint: "RSI(14) crosses back above 30 to buy, below 70 to sell." },
      { id: "breakout", label: "A breakout of the last 20 candles' high / low", hint: "Donchian-style range breakout." },
      { id: "macdCross", label: "MACD crosses its signal line", hint: "MACD(12, 26, 9) momentum turn." },
      { id: "engulfing", label: "An engulfing candle", hint: "A bullish engulfing to buy, bearish to sell." },
    ],
  },
  {
    id: "stop",
    title: "Where does your stop go?",
    options: [
      { id: "atr", label: "1.5 × ATR from the entry", hint: "Adapts to how much the market is moving." },
      { id: "signalCandle", label: "Just beyond the entry candle", hint: "Below its low for buys, above its high for sells." },
      { id: "recentSwing", label: "Beyond the last 10 candles' low / high", hint: "Under recent support or above resistance." },
      { id: "fixed", label: "A fixed distance", hint: "20 pips on FX; set points for CFDs later." },
    ],
  },
  {
    id: "target",
    title: "How do you take profit?",
    options: [
      { id: "r2", label: "At 2 × the risk", hint: "A fixed 2R target." },
      { id: "r3", label: "At 3 × the risk", hint: "Fewer wins, larger ones." },
      { id: "atr3", label: "3 × ATR from the entry", hint: "Volatility-based target." },
      { id: "trendExit", label: "No fixed target: exit when price closes back across the 20 EMA", hint: "Let winners run." },
    ],
  },
  {
    id: "session",
    title: "When do you trade, and how much do you risk?",
    options: [
      { id: "any", label: "Any time the market is open", hint: "" },
      { id: "london", label: "London session (07:00–16:00 UTC)", hint: "" },
      { id: "newYork", label: "New York session (12:00–21:00 UTC)", hint: "" },
      { id: "londonNewYork", label: "London and New York (07:00–21:00 UTC)", hint: "" },
    ],
  },
]);

export const DEFAULT_ANSWERS = Object.freeze({
  timeframe: "H1",
  trend: "dailyEma200",
  entry: "pullback",
  stop: "atr",
  target: "r2",
  session: "any",
  riskPercent: 1,
  maxDailyLosses: null,
  flatForWeekend: false,
});

const TREND_LABEL = {
  none: "",
  dailyEma200: "daily 200 EMA trend",
  dailyEmaStack: "daily 50/200 EMA trend",
  dailyStructure: "daily structure",
};

function trendBlock(trend) {
  switch (trend) {
    case "dailyEma200":
      return {
        series: { dailyClose: { type: "price", field: "close", timeframe: "D1" }, dailyEma200: { type: "ema", period: 200, timeframe: "D1" } },
        long: [{ op: ">", left: "dailyClose", right: "dailyEma200" }],
        short: [{ op: "<", left: "dailyClose", right: "dailyEma200" }],
      };
    case "dailyEmaStack":
      return {
        series: { dailyEma50: { type: "ema", period: 50, timeframe: "D1" }, dailyEma200: { type: "ema", period: 200, timeframe: "D1" } },
        long: [{ op: ">", left: "dailyEma50", right: "dailyEma200" }],
        short: [{ op: "<", left: "dailyEma50", right: "dailyEma200" }],
      };
    case "dailyStructure":
      return {
        series: { dailyTrend: { type: "structureTrend", timeframe: "D1" } },
        long: [{ op: ">", left: "dailyTrend", right: 0 }],
        short: [{ op: "<", left: "dailyTrend", right: 0 }],
      };
    default:
      return { series: {}, long: [], short: [] };
  }
}

function entryBlock(entry) {
  switch (entry) {
    case "pullback":
      return {
        name: "20 EMA pullback",
        series: { low: { type: "price", field: "low" }, high: { type: "price", field: "high" }, ema20: { type: "ema", period: 20 } },
        long: [
          { any: [0, 1, 2, 3, 4].map((offset) => ({ op: "<=", left: { series: "low", offset }, right: { series: "ema20", offset } })) },
          { op: ">", left: "close", right: "ema20" },
          { op: ">", left: "close", right: { series: "close", offset: 1 } },
        ],
        short: [
          { any: [0, 1, 2, 3, 4].map((offset) => ({ op: ">=", left: { series: "high", offset }, right: { series: "ema20", offset } })) },
          { op: "<", left: "close", right: "ema20" },
          { op: "<", left: "close", right: { series: "close", offset: 1 } },
        ],
      };
    case "emaCross":
      return {
        name: "50 EMA cross",
        series: { ema50: { type: "ema", period: 50 } },
        long: [{ op: "crossesAbove", left: "close", right: "ema50" }],
        short: [{ op: "crossesBelow", left: "close", right: "ema50" }],
      };
    case "rsiReversal":
      return {
        name: "RSI reversal",
        series: { rsi14: { type: "rsi", period: 14 } },
        long: [{ op: "crossesAbove", left: "rsi14", right: 30 }],
        short: [{ op: "crossesBelow", left: "rsi14", right: 70 }],
      };
    case "breakout":
      return {
        name: "20-candle breakout",
        // The channel up to the previous candle, so the break is measured against prior candles only.
        series: { channelHigh: { type: "donchian", period: 20, output: "high" }, channelLow: { type: "donchian", period: 20, output: "low" } },
        long: [{ op: ">", left: "close", right: { series: "channelHigh", offset: 1 } }],
        short: [{ op: "<", left: "close", right: { series: "channelLow", offset: 1 } }],
      };
    case "macdCross":
      return {
        name: "MACD cross",
        series: {
          macdLine: { type: "macd", fast: 12, slow: 26, signal: 9, output: "line" },
          macdSignal: { type: "macd", fast: 12, slow: 26, signal: 9, output: "signal" },
        },
        long: [{ op: "crossesAbove", left: "macdLine", right: "macdSignal" }],
        short: [{ op: "crossesBelow", left: "macdLine", right: "macdSignal" }],
      };
    case "engulfing":
      return {
        name: "Engulfing candle",
        series: {
          bullishEngulfing: { type: "pattern", pattern: "engulfing", direction: "bullish" },
          bearishEngulfing: { type: "pattern", pattern: "engulfing", direction: "bearish" },
        },
        long: [{ op: ">", left: "bullishEngulfing", right: 0 }],
        short: [{ op: ">", left: "bearishEngulfing", right: 0 }],
      };
    default:
      throw new Error(`Unknown entry "${entry}".`);
  }
}

function stopBlock(stop) {
  switch (stop) {
    case "atr":
      return { series: {}, stop: { type: "atr", multiple: 1.5, maxStopAtr: 3 } };
    case "signalCandle":
      return { series: {}, stop: { type: "signalCandle", bufferAtr: 0.1, maxStopAtr: 3 } };
    case "recentSwing":
      return {
        series: { recentLow: { type: "lowest", period: 10, source: "low" }, recentHigh: { type: "highest", period: 10, source: "high" } },
        stop: { type: "swing", longSeries: "recentLow", shortSeries: "recentHigh", bufferAtr: 0.25, maxStopAtr: 3 },
      };
    case "fixed":
      return { series: {}, stop: { type: "pips", pips: 20 } };
    default:
      throw new Error(`Unknown stop "${stop}".`);
  }
}

function targetBlock(target) {
  switch (target) {
    case "r2":
      return { series: {}, target: { type: "rr", r: 2 } };
    case "r3":
      return { series: {}, target: { type: "rr", r: 3 } };
    case "atr3":
      return { series: {}, target: { type: "atr", multiple: 3 } };
    case "trendExit":
      return {
        series: { ema20: { type: "ema", period: 20 } },
        target: { type: "none" },
        exits: { long: [{ op: "<", left: "close", right: "ema20" }], short: [{ op: ">", left: "close", right: "ema20" }] },
      };
    default:
      throw new Error(`Unknown target "${target}".`);
  }
}

const SESSIONS = {
  any: undefined,
  london: [{ startHour: 7, endHour: 16 }],
  newYork: [{ startHour: 12, endHour: 21 }],
  londonNewYork: [{ startHour: 7, endHour: 21 }],
};

/** The definition for a set of guided answers. */
export function buildGuidedStrategy(answers) {
  const settings = { ...DEFAULT_ANSWERS, ...answers };
  const trend = trendBlock(settings.trend);
  const entry = entryBlock(settings.entry);
  const stop = stopBlock(settings.stop);
  const target = targetBlock(settings.target);

  const both = (side) => {
    const parts = [...trend[side], ...entry[side]];
    return parts.length === 1 ? parts[0] : { all: parts };
  };

  const filters = {};
  // Trading hours mean nothing on a daily candle, so a daily strategy ignores the choice.
  if (SESSIONS[settings.session] && settings.timeframe !== "D1") filters.sessions = SESSIONS[settings.session];
  if (settings.flatForWeekend) filters.avoidWeekendHold = true;

  const risk = { riskPercent: settings.riskPercent };
  if (settings.maxDailyLosses) risk.maxDailyLosses = settings.maxDailyLosses;

  const trendWords = TREND_LABEL[settings.trend];
  const definition = {
    meta: {
      name: `${entry.name}${trendWords ? ` with ${trendWords}` : ""}`.slice(0, 80),
      description: "Built with the guided builder.",
    },
    entryTimeframe: settings.timeframe,
    series: {
      close: { type: "price", field: "close" },
      ...trend.series,
      ...entry.series,
      ...stop.series,
      ...target.series,
    },
    entry: { long: both("long"), short: both("short") },
    stop: stop.stop,
    target: target.target,
  };
  if (target.exits) definition.exits = target.exits;
  if (Object.keys(filters).length > 0) definition.filters = filters;
  definition.risk = risk;
  return definition;
}
