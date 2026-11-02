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
  maxStopAtr: number;
  closedInWindow: boolean;
};

export type WalkForwardFold = {
  trainStart: string;
  testStart: string;
  testEnd: string;
  chosenMaxStopAtr: number;
  trainTrades: number;
  trainAvgR: number | null;
  testTrades: number;
  testAvgR: number | null;
};

export type WalkForwardResult = {
  symbol: string;
  trainDays: number;
  testDays: number;
  folds: WalkForwardFold[];
  /** Stitched test-window trades, each using the setting chosen on the
   *  preceding training window only. This is the honest out-of-sample result. */
  outOfSampleTrades: WalkForwardTrade[];
  /** Each candidate held fixed across every test window: shows how sensitive
   *  results are to the setting. Not out-of-sample for model selection. */
  sensitivity: Array<{ maxStopAtr: number; trades: WalkForwardTrade[] }>;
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
  maxStopAtr: number;
  costs: WalkForwardCosts;
}): WalkForwardTrade[] {
  const hourly = options.hourlyCandles.filter(
    (candle) => toTimestamp(candle.time) + HOUR_MS <= options.endMs,
  );
  const daily = options.dailyCandles.filter(
    (candle) => toTimestamp(candle.time) < options.endMs,
  );
  const summary = runTrendPullbackBacktest({
    symbol: options.symbol,
    dailyCandles: daily,
    hourlyCandles: hourly,
    entryTimeframe: "H1",
    strategy: "trend-pullback",
    requestedDays: (options.endMs - options.startMs) / DAY_MS,
    startingBalance: 10_000,
    spreadPips: options.costs.spreadPips,
    slippagePips: options.costs.slippagePips,
    commissionPerLotPerSideUsd: options.costs.commissionPerLotPerSideUsd,
    maxStopAtrByTimeframe: {
      H1: options.maxStopAtr,
      H4: defaultMaxStopAtrByTimeframe.H4,
    },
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
  trainDays = 180,
  testDays = 60,
  candidateMaxStopAtr = [1.5, 2, 2.5, 3],
  minTrainTrades = 10,
}: {
  symbol: string;
  dailyCandles: Candle[];
  hourlyCandles: Candle[];
  costs: WalkForwardCosts;
  trainDays?: number;
  testDays?: number;
  candidateMaxStopAtr?: number[];
  minTrainTrades?: number;
}): WalkForwardResult {
  if (
    !(trainDays > 0) ||
    !(testDays > 0) ||
    candidateMaxStopAtr.length === 0 ||
    candidateMaxStopAtr.some((value) => !(value > 0))
  ) {
    throw new Error("Walk-forward windows and candidate settings must be positive.");
  }
  const daily = [...dailyCandles].sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
  const hourly = [...hourlyCandles].sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
  const empty: WalkForwardResult = {
    symbol,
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
    toTimestamp(hourly[59].time) + HOUR_MS,
  );
  const dataEndMs = toTimestamp(hourly.at(-1)!.time) + HOUR_MS;
  const defaultSetting = defaultMaxStopAtrByTimeframe.H1;

  const result = empty;
  for (
    let testStartMs = warmedUpMs + trainDays * DAY_MS;
    testStartMs + testDays * DAY_MS <= dataEndMs;
    testStartMs += testDays * DAY_MS
  ) {
    const trainStartMs = testStartMs - trainDays * DAY_MS;
    const testEndMs = testStartMs + testDays * DAY_MS;

    const trainScores = candidateMaxStopAtr.map((maxStopAtr) => {
      const trades = runWindow({
        symbol,
        dailyCandles: daily,
        hourlyCandles: hourly,
        startMs: trainStartMs,
        endMs: testStartMs,
        maxStopAtr,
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
