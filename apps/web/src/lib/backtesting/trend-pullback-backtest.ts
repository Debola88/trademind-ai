import {
  buildTrendPullbackSignal,
  defaultMaxStopAtrByTimeframe,
} from "@trademind/shared/strategy/trend-pullback";
import { buildTrendTradingSignal } from "@trademind/shared/strategy/trend-trading";
import { buildTopDownStructureSignal } from "@trademind/shared/strategy/top-down-structure";
import {
  buildEmaBreakoutSignal,
  EMA_BREAKOUT_VARIANTS,
  emaBreakoutExitTriggered,
} from "@trademind/shared/strategy/ema-breakout";

type Candle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type TrendBacktestTrade = {
  symbol: string;
  direction: "BUY" | "SELL";
  entryTime: string;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  commissionUsd: number;
  result: "Target" | "Stop" | "Reversal" | "Open";
  exitTime: string | null;
  exit: number | null;
  pnl: number;
  unrealizedPnl: number;
  netR: number;
};

export type TrendBacktestSummary = {
  symbol: string;
  entryTimeframe: "H1" | "H4" | "M15";
  totalTrades: number;
  closedTrades: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  startingBalance: number;
  endingBalance: number;
  endingEquity: number;
  commissionPaidUsd: number;
  inSampleCandleCount: number;
  outOfSampleCandleCount: number;
  startTime: string;
  endTime: string;
  outOfSampleStartTime: string;
  equityCurve: Array<{ time: string; value: number }>;
  trades: TrendBacktestTrade[];
};

function toTimestamp(value: string) {
  const isoTime = value.replace(" ", "T");
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
    ? isoTime
    : `${isoTime}Z`;
  return Date.parse(normalized);
}

function pipSize(symbol: string) {
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
}

function pipValueUsdPerLot(symbol: string, price: number, pip: number) {
  return symbol.endsWith("JPY") ? (100_000 * pip) / price : 100_000 * pip;
}

function atr(candles: Candle[], period = 14) {
  const window = candles.slice(-period);
  if (window.length === 0) return 0;
  return window.reduce((total, candle, index) => {
    const previousClose = index === 0 ? candle.close : window[index - 1].close;
    return total + Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  }, 0) / window.length;
}

function trendTradingAtr(candles: Candle[]) {
  const window = candles.slice(-15);
  const trueRanges = window.slice(1).map((candle, index) => {
    const previousClose = window[index].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  return trueRanges.length === 0
    ? 0
    : trueRanges.reduce((total, range) => total + range, 0) /
        trueRanges.length;
}

function isValidCandle(candle: Candle) {
  return (
    Boolean(candle.time) &&
    Number.isFinite(toTimestamp(candle.time)) &&
    [candle.open, candle.high, candle.low, candle.close].every(
      (price) => Number.isFinite(price) && price > 0,
    ) &&
    candle.high >= Math.max(candle.open, candle.close, candle.low) &&
    candle.low <= Math.min(candle.open, candle.close, candle.high)
  );
}

function emptySummary(
  symbol: string,
  entryTimeframe: "H1" | "H4" | "M15",
  startingBalance: number,
  entryCandles: Candle[],
  inSampleCandleCount: number,
  testStartIndex: number,
): TrendBacktestSummary {
  const selectedCandles = entryCandles.slice(testStartIndex);
  return {
    symbol,
    entryTimeframe,
    totalTrades: 0,
    closedTrades: 0,
    winRatePct: 0,
    totalReturnPct: 0,
    avgR: 0,
    profitFactor: null,
    maxDrawdownPct: 0,
    startingBalance,
    endingBalance: startingBalance,
    endingEquity: startingBalance,
    commissionPaidUsd: 0,
    inSampleCandleCount,
    outOfSampleCandleCount: selectedCandles.length,
    startTime: selectedCandles[0]?.time ?? "",
    endTime: selectedCandles.at(-1)?.time ?? "",
    outOfSampleStartTime: selectedCandles[0]?.time ?? "",
    equityCurve: selectedCandles.map((candle) => ({
      time: candle.time,
      value: startingBalance,
    })),
    trades: [],
  };
}

export function runTrendPullbackBacktest({
  symbol,
  dailyCandles,
  hourlyCandles,
  entryTimeframe = "H1",
  strategy = "trend-pullback",
  requestedDays,
  startingBalance,
  spreadPips,
  slippagePips,
  commissionPerLotPerSideUsd,
  maxStopAtrByTimeframe = defaultMaxStopAtrByTimeframe,
}: {
  symbol: string;
  dailyCandles: Candle[];
  hourlyCandles: Candle[];
  /** M15 is only used by the 15-minute EMA breakout variant. */
  entryTimeframe?: "H1" | "H4" | "M15";
  strategy?:
    | "trend-pullback"
    | "trend-trading"
    | "top-down-structure"
    | "ema-breakout-swing"
    | "ema-breakout-day";
  requestedDays: number;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
  maxStopAtrByTimeframe?: { H1: number; H4: number } | null;
}): TrendBacktestSummary {
  if (
    !Number.isFinite(requestedDays) ||
    requestedDays <= 0 ||
    !Number.isFinite(startingBalance) ||
    startingBalance <= 0 ||
    !Number.isFinite(spreadPips) ||
    spreadPips < 0 ||
    !Number.isFinite(slippagePips) ||
    slippagePips < 0 ||
    !Number.isFinite(commissionPerLotPerSideUsd) ||
    commissionPerLotPerSideUsd < 0
  ) {
    throw new Error("Backtest period, balance, and trading costs must be valid non-negative values.");
  }
  if (
    [...dailyCandles, ...hourlyCandles].some((candle) => !isValidCandle(candle))
  ) {
    throw new Error("Historical data contains invalid candle values.");
  }

  const daily = [...dailyCandles].sort(
    (a, b) => toTimestamp(a.time) - toTimestamp(b.time),
  );
  const entryCandles = [...hourlyCandles].sort(
    (a, b) => toTimestamp(a.time) - toTimestamp(b.time),
  );
  const entryDurationMs = entryTimeframe === "M15"
    ? 15 * 60 * 1000
    : entryTimeframe === "H1"
      ? 60 * 60 * 1000
      : 4 * 60 * 60 * 1000;
  // The EMA breakout strategy needs a longer window for the 50 EMA (and, on
  // 15-minute entries, to build its 1-hour and 4-hour structure).
  const emaBreakoutVariant =
    strategy === "ema-breakout-swing" ? "swing" : strategy === "ema-breakout-day" ? "day" : null;
  const signalLookback = emaBreakoutVariant ? EMA_BREAKOUT_VARIANTS[emaBreakoutVariant].lookback : 60;
  const latestEntryCandle = entryCandles.at(-1);
  if (!latestEntryCandle || daily.length < 200 || entryCandles.length < 60) {
    return emptySummary(
      symbol,
      entryTimeframe,
      startingBalance,
      entryCandles,
      0,
      0,
    );
  }

  const periodStart =
    toTimestamp(latestEntryCandle.time) +
    entryDurationMs -
    requestedDays * 24 * 60 * 60 * 1000;
  const testStartIndex = Math.max(
    0,
    entryCandles.findIndex(
      (candle) => toTimestamp(candle.time) + entryDurationMs > periodStart,
    ),
  );
  const pip = pipSize(symbol);
  const transactionCostPips = spreadPips + slippagePips * 2;
  const trades: TrendBacktestTrade[] = [];
  const equityCurve: Array<{ time: string; value: number }> = [];
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  let activeTrade:
    | {
        trade: TrendBacktestTrade;
        riskAmount: number;
        riskPips: number;
        pipValue: number;
      }
    | undefined;

  for (let index = testStartIndex; index < entryCandles.length; index += 1) {
    const candle = entryCandles[index];
    let markToMarketEquity = balance;

    if (activeTrade) {
      const { trade, riskAmount, riskPips, pipValue } = activeTrade;
      const isLong = trade.direction === "BUY";
      const stopGapped = isLong
        ? candle.open <= trade.stopLoss
        : candle.open >= trade.stopLoss;
      const targetGapped = isLong
        ? candle.open >= trade.takeProfit
        : candle.open <= trade.takeProfit;
      const stopTouched =
        stopGapped ||
        (isLong ? candle.low <= trade.stopLoss : candle.high >= trade.stopLoss);
      const targetTouched =
        targetGapped ||
        (isLong ? candle.high >= trade.takeProfit : candle.low <= trade.takeProfit);
      const candleCloseTime = toTimestamp(candle.time) + entryDurationMs;
      const availableDaily = daily.filter(
        (dailyCandle) =>
          toTimestamp(dailyCandle.time) + 24 * 60 * 60 * 1000 <=
          candleCloseTime,
      );
      const reversalSignal =
        strategy === "trend-trading"
          ? buildTrendTradingSignal({
              symbol,
              dailyCandles: availableDaily,
              ...(entryTimeframe === "H1"
                ? { h1Candles: entryCandles.slice(Math.max(0, index - 59), index + 1) }
                : { h4Candles: entryCandles.slice(Math.max(0, index - 59), index + 1) }),
              generatedAt: new Date(candleCloseTime).toISOString(),
              maxStopAtrByTimeframe,
            })
          : null;
      const emaExit =
        emaBreakoutVariant !== null &&
        emaBreakoutExitTriggered(
          entryCandles.slice(Math.max(0, index - signalLookback + 1), index + 1),
          trade.direction,
        );
      const trendReversed =
        emaExit ||
        (reversalSignal != null &&
          reversalSignal.direction !== "WAIT" &&
          reversalSignal.direction !== trade.direction);
      const result = stopTouched
        ? "Stop"
        : targetTouched
          ? "Target"
          : trendReversed
            ? "Reversal"
            : "Open";
      const exit = stopTouched
        ? stopGapped
          ? candle.open
          : trade.stopLoss
        : targetTouched
          ? targetGapped
            ? candle.open
            : trade.takeProfit
          : candle.close;
      const grossPnl =
        (isLong ? exit - trade.entry : trade.entry - exit) *
        (pipValue / pip) *
        trade.lots;
      const transactionCostUsd =
        transactionCostPips * pipValue * trade.lots;
      const pnl =
        grossPnl - transactionCostUsd - trade.commissionUsd;
      trade.netR = pnl / riskAmount;

      if (result !== "Open") {
        trade.result = result;
        trade.exit = exit;
        trade.exitTime = candle.time;
        trade.pnl = pnl;
        trade.unrealizedPnl = 0;
        balance += pnl;
        markToMarketEquity = balance;
        activeTrade = undefined;
      } else {
        trade.exit = exit;
        trade.unrealizedPnl = pnl;
        markToMarketEquity = balance + pnl;
      }
    } else if (index > testStartIndex) {
      const signalIndex = index - 1;
      const signalCandle = entryCandles[signalIndex];
      const signalCloseTime =
        toTimestamp(signalCandle.time) + entryDurationMs;
      const availableDaily = daily.filter(
        (dailyCandle) =>
          toTimestamp(dailyCandle.time) + 24 * 60 * 60 * 1000 <=
          signalCloseTime,
      );
      const signal =
        emaBreakoutVariant !== null
          ? buildEmaBreakoutSignal({
              symbol,
              variant: emaBreakoutVariant,
              dailyCandles: availableDaily,
              entryCandles: entryCandles.slice(
                Math.max(0, signalIndex - signalLookback + 1),
                signalIndex + 1,
              ),
              generatedAt: new Date(signalCloseTime).toISOString(),
            })
          : strategy === "top-down-structure"
          ? buildTopDownStructureSignal({
              symbol,
              dailyCandles: availableDaily,
              h1Candles: entryCandles.slice(Math.max(0, signalIndex - 59), signalIndex + 1),
              generatedAt: new Date(signalCloseTime).toISOString(),
            })
          : strategy === "trend-trading"
          ? buildTrendTradingSignal({
              symbol,
              dailyCandles: availableDaily,
              ...(entryTimeframe === "H1"
                ? { h1Candles: entryCandles.slice(Math.max(0, signalIndex - 59), signalIndex + 1) }
                : { h4Candles: entryCandles.slice(Math.max(0, signalIndex - 59), signalIndex + 1) }),
              generatedAt: new Date(signalCloseTime).toISOString(),
              maxStopAtrByTimeframe,
            })
          : buildTrendPullbackSignal({
              symbol,
              dailyCandles: availableDaily,
              ...(entryTimeframe === "H1"
                ? { h1Candles: entryCandles.slice(Math.max(0, signalIndex - 59), signalIndex + 1) }
                : { h4Candles: entryCandles.slice(Math.max(0, signalIndex - 59), signalIndex + 1) }),
                generatedAt: new Date(signalCloseTime).toISOString(),
                maxStopAtrByTimeframe,
            });

      if (
        (signal.direction === "BUY" || signal.direction === "SELL") &&
        signal.stopLoss != null &&
        signal.takeProfit != null
      ) {
        const isLong = signal.direction === "BUY";
        const entry = candle.open;
        const signalCandles = entryCandles.slice(
          Math.max(0, signalIndex - 59),
          signalIndex + 1,
        );
        const atrValue = strategy === "trend-trading"
          ? trendTradingAtr(signalCandles)
          : atr(signalCandles.slice(-14));
        const validLevels = isLong
          ? signal.stopLoss < entry && signal.takeProfit > entry
          : signal.stopLoss > entry && signal.takeProfit < entry;
        const stopWithinAtrLimit =
          maxStopAtrByTimeframe === null ||
          entryTimeframe === "M15" ||
          (atrValue > 0 &&
            Math.abs(entry - signal.stopLoss) <=
              atrValue * maxStopAtrByTimeframe[entryTimeframe]);
        if (validLevels && stopWithinAtrLimit) {
          const riskDistance = Math.abs(entry - signal.stopLoss);
          const riskPips = riskDistance / pip;
          const pipValue = pipValueUsdPerLot(symbol, entry, pip);
          const riskAmount = balance * 0.01;
          const lots =
            riskAmount /
            (riskPips * pipValue +
              transactionCostPips * pipValue +
              commissionPerLotPerSideUsd * 2);
          const commissionUsd = commissionPerLotPerSideUsd * 2 * lots;
          const trade: TrendBacktestTrade = {
            symbol,
            direction: signal.direction,
            entryTime: candle.time,
            entry,
            stopLoss: signal.stopLoss,
            takeProfit: signal.takeProfit,
            lots,
            commissionUsd,
            result: "Open",
            exitTime: null,
            exit: entry,
            pnl: 0,
            unrealizedPnl: 0,
            netR: 0,
          };
          trades.push(trade);
          activeTrade = { trade, riskAmount, riskPips, pipValue };

          const isStopHit = isLong
            ? candle.low <= trade.stopLoss
            : candle.high >= trade.stopLoss;
          const isTargetHit = isLong
            ? candle.high >= trade.takeProfit
            : candle.low <= trade.takeProfit;
          if (isStopHit || isTargetHit) {
            const stopFirst = isStopHit;
            const exit = stopFirst ? trade.stopLoss : trade.takeProfit;
            const grossPnl =
              (isLong ? exit - entry : entry - exit) *
              (pipValue / pip) *
              lots;
            const pnl =
              grossPnl -
              transactionCostPips * pipValue * lots -
              commissionUsd;
            trade.result = stopFirst ? "Stop" : "Target";
            trade.exit = exit;
            trade.exitTime = candle.time;
            trade.pnl = pnl;
            trade.netR = pnl / riskAmount;
            balance += pnl;
            markToMarketEquity = balance;
            activeTrade = undefined;
          } else {
            const grossPnl =
              (isLong ? candle.close - entry : entry - candle.close) *
              (pipValue / pip) *
              lots;
            const pnl =
              grossPnl -
              transactionCostPips * pipValue * lots -
              commissionUsd;
            trade.exit = candle.close;
            trade.unrealizedPnl = pnl;
            trade.netR = pnl / riskAmount;
            markToMarketEquity = balance + pnl;
          }
        }
      }
    }

    peak = Math.max(peak, markToMarketEquity);
    maxDrawdownPct = Math.max(
      maxDrawdownPct,
      peak > 0 ? ((peak - markToMarketEquity) / peak) * 100 : 0,
    );
    equityCurve.push({ time: candle.time, value: markToMarketEquity });
  }

  const closedTrades = trades.filter((trade) => trade.result !== "Open");
  const grossProfit = closedTrades
    .filter((trade) => trade.pnl > 0)
    .reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(
    closedTrades
      .filter((trade) => trade.pnl < 0)
      .reduce((sum, trade) => sum + trade.pnl, 0),
  );
  const endingEquity =
    balance +
    trades
      .filter((trade) => trade.result === "Open")
      .reduce((sum, trade) => sum + trade.unrealizedPnl, 0);
  const selectedCandles = entryCandles.slice(testStartIndex);

  return {
    symbol,
    entryTimeframe,
    totalTrades: trades.length,
    closedTrades: closedTrades.length,
    winRatePct:
      closedTrades.length === 0
        ? 0
        : (closedTrades.filter((trade) => trade.pnl > 0).length /
            closedTrades.length) *
          100,
    totalReturnPct: ((endingEquity - startingBalance) / startingBalance) * 100,
    avgR:
      closedTrades.length === 0
        ? 0
        : closedTrades.reduce((sum, trade) => sum + trade.netR, 0) /
          closedTrades.length,
    profitFactor:
      grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    maxDrawdownPct,
    startingBalance,
    endingBalance: balance,
    endingEquity,
    commissionPaidUsd: trades.reduce(
      (sum, trade) => sum + trade.commissionUsd,
      0,
    ),
    inSampleCandleCount: testStartIndex,
    outOfSampleCandleCount: selectedCandles.length,
    startTime: selectedCandles[0]?.time ?? "",
    endTime: selectedCandles.at(-1)?.time ?? "",
    outOfSampleStartTime: selectedCandles[0]?.time ?? "",
    equityCurve,
    trades,
  };
}
