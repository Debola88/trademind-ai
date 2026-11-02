import { defaultMaxStopAtrByTimeframe } from "@trademind/shared/strategy/trend-pullback";
import { runTrendPullbackBacktest } from "./trend-pullback-backtest";

type Candle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MIN_DAILY_WARMUP = 200;

export type WalkForwardTrade = {
  symbol: string;
  entryTime: string;
  netR: number;
  maxStopAtr: number | null;
  closedInWindow: boolean;
};

export type WalkForwardFold = {
  trainStart: string;
  testStart: string;
  testEnd: string;
  chosenMaxStopAtr: number | null;
  trainTrades: number;
  trainAvgR: number | null;
  testTrades: number;
  testAvgR: number | null;
};

export type WalkForwardStrategy =
  | "trend-pullback"
  | "top-down-structure"
  | "ema-breakout-swing"
  | "ema-breakout-day";

/** Entry candle size per strategy; the 15-minute EMA variant passes 15-minute
 *  candles in the hourlyCandles argument. */
function entryTimeframeFor(strategy: WalkForwardStrategy) {
  return strategy === "ema-breakout-day"
    ? { label: "M15" as const, ms: 15 * 60 * 1000 }
    : { label: "H1" as const, ms: HOUR_MS };
}

export type WalkForwardResult = {
  symbol: string;
  strategy: WalkForwardStrategy;
  trainDays: number;
  testDays: number;
  folds: WalkForwardFold[];
  /** Stitched test-window trades, each using the setting chosen on the
   *  preceding training window only. This is the honest out-of-sample result. */
  outOfSampleTrades: WalkForwardTrade[];
  /** Each candidate held fixed across every test window: shows how sensitive
   *  results are to the setting. Not out-of-sample for model selection. */
  sensitivity: Array<{ maxStopAtr: number | null; trades: WalkForwardTrade[] }>;
};

function toTimestamp(value: string) {
  const isoTime = value.replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime) ? isoTime : `${isoTime}Z`);
}

function average(values: number[]) {
  return values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Runs the existing bar-by-bar engine on one window, seeing only candles that
 * had closed by the window end, and returns the trades entered inside it.
 * Trades still open at the window end are marked to the last close, so losing
 * trades that have not hit their stop yet are not silently dropped.
 */
function runWindow(options: {
  symbol: string;
  dailyCandles: Candle[];
  hourlyCandles: Candle[];
  startMs: number;
  endMs: number;
  maxStopAtr: number | null;
  strategy: WalkForwardStrategy;
  costs: WalkForwardCosts;
}): WalkForwardTrade[] {
  const hourly = options.hourlyCandles.filter(
    (candle) => toTimestamp(candle.time) + entryTimeframeFor(options.strategy).ms <= options.endMs,
  );
  const daily = options.dailyCandles.filter(
    (candle) => toTimestamp(candle.time) < options.endMs,
  );
  const summary = runTrendPullbackBacktest({
    symbol: options.symbol,
    dailyCandles: daily,
    hourlyCandles: hourly,
    entryTimeframe: entryTimeframeFor(options.strategy).label,
    strategy: options.strategy,
    requestedDays: (options.endMs - options.startMs) / DAY_MS,
    startingBalance: 10_000,
    spreadPips: options.costs.spreadPips,
    slippagePips: options.costs.slippagePips,
    commissionPerLotPerSideUsd: options.costs.commissionPerLotPerSideUsd,
    // null means no ATR cap on the stop (strategies whose stop is set by
    // higher-timeframe structure rather than entry-candle volatility).
    maxStopAtrByTimeframe:
      options.maxStopAtr === null
        ? null
        : { H1: options.maxStopAtr, H4: defaultMaxStopAtrByTimeframe.H4 },
  });
  return summary.trades
    .filter((trade) => {
      const entryMs = toTimestamp(trade.entryTime);
      return entryMs >= options.startMs && entryMs < options.endMs;
    })
    .map((trade) => ({
      symbol: options.symbol,
      entryTime: trade.entryTime,
      netR: trade.netR,
      maxStopAtr: options.maxStopAtr,
      closedInWindow: trade.result !== "Open",
    }));
}

export type WalkForwardCosts = {
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
};

/**
 * Rolling walk-forward validation of the H1 Trend Pullback strategy.
 *
 * For each fold, every candidate stop-size limit (max stop distance in ATR) is
 * scored on the training window, the best one is chosen using training data
 * only, and it is then run on the following, unseen test window. Test windows
 * do not overlap, and only their trades form the out-of-sample result.
 */
export function runTrendPullbackWalkForward({
  symbol,
  dailyCandles,
  hourlyCandles,
  costs,
  strategy = "trend-pullback",
  trainDays = 180,
  testDays = 60,
  candidateMaxStopAtr = strategy === "trend-pullback" ? [1.5, 2, 2.5, 3] : [null],
  minTrainTrades = 10,
}: {
  symbol: string;
  dailyCandles: Candle[];
  hourlyCandles: Candle[];
  costs: WalkForwardCosts;
  /** Strategies with nothing to tune use a single null candidate: every fold
   *  is then a plain run on unseen data with no setting chosen. */
  strategy?: WalkForwardStrategy;
  trainDays?: number;
  testDays?: number;
  candidateMaxStopAtr?: Array<number | null>;
  minTrainTrades?: number;
}): WalkForwardResult {
  if (
    !(trainDays > 0) ||
    !(testDays > 0) ||
    candidateMaxStopAtr.length === 0 ||
    candidateMaxStopAtr.some((value) => value !== null && !(value > 0))
  ) {
    throw new Error("Walk-forward windows and candidate settings must be positive.");
  }
  const daily = [...dailyCandles].sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
  const hourly = [...hourlyCandles].sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
  const empty: WalkForwardResult = {
    symbol,
    strategy,
    trainDays,
    testDays,
    folds: [],
    outOfSampleTrades: [],
    sensitivity: candidateMaxStopAtr.map((maxStopAtr) => ({ maxStopAtr, trades: [] })),
  };
  if (daily.length <= MIN_DAILY_WARMUP || hourly.length < 60) return empty;

  // Training can only start once 200 daily candles exist for the trend filter
  // and 60 hourly candles exist for the entry indicators.
  const warmedUpMs = Math.max(
    toTimestamp(daily[MIN_DAILY_WARMUP - 1].time) + DAY_MS,
    toTimestamp(hourly[59].time) + entryTimeframeFor(strategy).ms,
  );
  const dataEndMs = toTimestamp(hourly.at(-1)!.time) + entryTimeframeFor(strategy).ms;
  const defaultSetting = strategy === "trend-pullback" ? defaultMaxStopAtrByTimeframe.H1 : null;

  const result = empty;
  for (
    let testStartMs = warmedUpMs + trainDays * DAY_MS;
    testStartMs + testDays * DAY_MS <= dataEndMs;
    testStartMs += testDays * DAY_MS
  ) {
    const trainStartMs = testStartMs - trainDays * DAY_MS;
    const testEndMs = testStartMs + testDays * DAY_MS;

    const trainScores = candidateMaxStopAtr.map((maxStopAtr) => {
      // With a single candidate there is nothing to choose, so skip training.
      if (candidateMaxStopAtr.length === 1) {
        return { maxStopAtr, trades: [] as WalkForwardTrade[], avgR: null as number | null };
      }
      const trades = runWindow({
        symbol,
        dailyCandles: daily,
        hourlyCandles: hourly,
        startMs: trainStartMs,
        endMs: testStartMs,
        maxStopAtr,
        strategy,
        costs,
      });
      return { maxStopAtr, trades, avgR: average(trades.map((trade) => trade.netR)) };
    });
    // Choose on training data only. With too few training trades no setting is
    // trustworthy, so fall back to the default instead of fitting to noise.
    const eligible = trainScores.filter(
      (score) => score.trades.length >= minTrainTrades && score.avgR !== null,
    );
    const chosen = eligible.length === 0
      ? trainScores.find((score) => score.maxStopAtr === defaultSetting) ?? trainScores[0]
      : eligible.reduce((best, score) =>
          (score.avgR as number) > (best.avgR as number) ||
          ((score.avgR as number) === (best.avgR as number) && score.maxStopAtr === defaultSetting)
            ? score
            : best,
        );

    const testByCandidate = candidateMaxStopAtr.map((maxStopAtr) => ({
      maxStopAtr,
      trades: runWindow({
        symbol,
        dailyCandles: daily,
        hourlyCandles: hourly,
        startMs: testStartMs,
        endMs: testEndMs,
        maxStopAtr,
        strategy,
        costs,
      }),
    }));
    for (const candidate of testByCandidate) {
      result.sensitivity
        .find((entry) => entry.maxStopAtr === candidate.maxStopAtr)!
        .trades.push(...candidate.trades);
    }
    const testTrades =
      testByCandidate.find((candidate) => candidate.maxStopAtr === chosen.maxStopAtr)!.trades;
    result.outOfSampleTrades.push(...testTrades);
    result.folds.push({
      trainStart: new Date(trainStartMs).toISOString(),
      testStart: new Date(testStartMs).toISOString(),
      testEnd: new Date(testEndMs).toISOString(),
      chosenMaxStopAtr: chosen.maxStopAtr,
      trainTrades: chosen.trades.length,
      trainAvgR: chosen.avgR,
      testTrades: testTrades.length,
      testAvgR: average(testTrades.map((trade) => trade.netR)),
    });
  }
  return result;
}
