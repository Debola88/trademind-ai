import { evaluateLondonMomentumRules } from "@/lib/london-momentum-rules.mjs";

export type BacktestCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type BacktestTrade = {
  time: string;
  side: "Long" | "Short";
  entry: number;
  exit: number;
  lots: number;
  commissionUsd: number;
  netR: number;
  pnl: number;
  unrealizedPnl: number;
  result: "Target" | "Stop" | "Open";
};

export type BacktestResult = {
  source: string;
  strategyName: string;
  enabledRules: boolean[];
  symbol: string;
  interval: string;
  requestedDays: number;
  startTime: string;
  endTime: string;
  candleCount: number;
  inSampleCandleCount: number;
  outOfSampleStartTime: string;
  outOfSampleCandleCount: number;
  startingBalance: number;
  endingBalance: number;
  endingEquity: number;
  commissionPaidUsd: number;
  commissionPerLotPerSideUsd: number;
  spreadPips: number;
  slippagePips: number;
  totalReturnPct: number;
  winRatePct: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  trades: BacktestTrade[];
  equityCurve: Array<{ time: string; value: number }>;
};

export type BacktestOptions = {
  strategyName: string;
  symbol: string;
  source: string;
  candles: BacktestCandle[];
  requestedDays: number;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
  enabledRules: boolean[];
};

export function getBacktestHistoryDays(outOfSampleDays: number) {
  if (![7, 30, 90].includes(outOfSampleDays)) {
    throw new Error("Choose a supported out-of-sample window.");
  }
  return Math.ceil(outOfSampleDays / 0.3);
}

export function resolveCandleExit(
  side: "Long" | "Short",
  candle: BacktestCandle,
  stop: number,
  target: number,
): { exit: number; result: "Stop" | "Target" } | null {
  const stopGapped = side === "Long" ? candle.open <= stop : candle.open >= stop;
  const targetGapped =
    side === "Long" ? candle.open >= target : candle.open <= target;
  const stopTouched =
    stopGapped ||
    (side === "Long" ? candle.low <= stop : candle.high >= stop);
  const targetTouched =
    targetGapped ||
    (side === "Long" ? candle.high >= target : candle.low <= target);

  if (stopTouched) {
    return { exit: stopGapped ? candle.open : stop, result: "Stop" };
  }
  if (targetTouched) {
    return { exit: targetGapped ? candle.open : target, result: "Target" };
  }
  return null;
}

function ema(values: number[], period: number) {
  const result = Array<number>(values.length).fill(Number.NaN);
  const multiplier = 2 / (period + 1);
  let average = 0;

  for (let i = 0; i < values.length; i += 1) {
    if (i === period - 1) {
      average =
        values.slice(0, period).reduce((sum, value) => sum + value, 0) /
        period;
      result[i] = average;
    } else if (i >= period) {
      average = (values[i] - average) * multiplier + average;
      result[i] = average;
    }
  }

  return result;
}

function pipSize(symbol: string) {
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
}

export function runLondonMomentumPullback(
  options: BacktestOptions,
): BacktestResult {
  const {
    symbol,
    strategyName,
    source,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
    enabledRules,
    requestedDays,
  } = options;
  const timestampMs = (time: string) => {
    const isoTime = time.replace(" ", "T");
    const normalizedTime =
      /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
        ? isoTime
        : `${isoTime}Z`;
    return Date.parse(normalizedTime);
  };
  const candles = [...options.candles].sort(
    (a, b) => timestampMs(a.time) - timestampMs(b.time),
  );

  if (![7, 30, 90].includes(requestedDays)) {
    throw new Error("Choose a supported out-of-sample window.");
  }
  if (
    !Number.isFinite(startingBalance) ||
    startingBalance <= 0 ||
    !Number.isFinite(spreadPips) ||
    spreadPips < 0 ||
    !Number.isFinite(slippagePips) ||
    slippagePips < 0 ||
    !Number.isFinite(commissionPerLotPerSideUsd) ||
    commissionPerLotPerSideUsd < 0
  ) {
    throw new Error("Balance, spread, or slippage assumptions are invalid.");
  }
  if (
    candles.some(
      (candle) =>
        !candle.time ||
        !Number.isFinite(timestampMs(candle.time)) ||
        ![candle.open, candle.high, candle.low, candle.close].every(
          (price) => Number.isFinite(price) && price > 0,
        ) ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high),
    )
  ) {
    throw new Error("Historical data contains invalid candle values.");
  }
  if (candles.length === 0) {
    throw new Error("No historical candles are available.");
  }
  const holdoutCutoff =
    timestampMs(candles[candles.length - 1].time) - requestedDays * 86_400_000;
  const testStartIndex = candles.findIndex(
    (candle) => timestampMs(candle.time) >= holdoutCutoff,
  );
  const outOfSampleCandleCount = candles.length - testStartIndex;
  if (
    candles.length < 200 ||
    testStartIndex < 50 ||
    outOfSampleCandleCount < 60
  ) {
    throw new Error(
      `Need at least 200 total hourly candles, including 50 prior candles and 60 completed candles in the ${requestedDays}-day out-of-sample window; received ${candles.length} total, ${Math.max(0, testStartIndex)} prior, and ${Math.max(0, outOfSampleCandleCount)} out-of-sample candles.`,
    );
  }

  const closes = candles.map((candle) => candle.close);
  const fastEma = ema(closes, 20);
  const slowEma = ema(closes, 50);
  const pip = pipSize(symbol);
  const transactionCostPips = spreadPips + slippagePips * 2;
  const trades: BacktestTrade[] = [];
  const equityCurve = [
    { time: candles[testStartIndex].time, value: startingBalance },
  ];
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  const firstEntryIndex = testStartIndex;
  for (let signalIndex = firstEntryIndex; signalIndex < candles.length - 1; ) {
    const signal = candles[signalIndex];
    const ruleDecision = evaluateLondonMomentumRules({
      candles,
      signalIndex,
      ema20: fastEma[signalIndex],
      ema50: slowEma[signalIndex],
      enabledRules,
    });
    const longSignal = ruleDecision.direction === "BUY";
    const shortSignal = ruleDecision.direction === "SELL";

    if (longSignal === shortSignal) {
      signalIndex += 1;
      continue;
    }

    const side = longSignal ? "Long" : "Short";
    const entryIndex = signalIndex + 1;
    const entry = candles[entryIndex].open;
    const stopBuffer = pip;
    const swing = candles.slice(signalIndex - 4, signalIndex + 1);
    const stop =
      side === "Long"
        ? Math.min(...swing.map((candle) => candle.low)) - stopBuffer
        : Math.max(...swing.map((candle) => candle.high)) + stopBuffer;
    const riskDistance = Math.abs(entry - stop);

    if (!Number.isFinite(riskDistance) || riskDistance < pip) {
      signalIndex += 1;
      continue;
    }

    const riskPips = riskDistance / pip;
    const target =
      side === "Long"
        ? entry + riskDistance * 2
        : entry - riskDistance * 2;
    const pipValueUsdPerLot = symbol.endsWith("JPY")
      ? (100_000 * pip) / entry
      : 100_000 * pip;
    const positionRisk = balance * 0.01;
    const lots = positionRisk / (riskPips * pipValueUsdPerLot);
    const commissionUsd = commissionPerLotPerSideUsd * 2 * lots;
    const netRAt = (price: number) =>
      ((side === "Long" ? price - entry : entry - price) / pip -
        transactionCostPips -
        commissionUsd / (lots * pipValueUsdPerLot)) /
      riskPips;
    let exitIndex = entryIndex;
    let exit = candles[entryIndex].close;
    let result: BacktestTrade["result"] = "Open";

    for (let i = entryIndex; i < candles.length; i += 1) {
      const candle = candles[i];
      const candleExit = resolveCandleExit(side, candle, stop, target);
      if (candleExit) {
        exit = candleExit.exit;
        exitIndex = i;
        result = candleExit.result;
      } else {
        exit = candle.close;
        exitIndex = i;
      }

      const markedEquity = balance + positionRisk * netRAt(exit);
      equityCurve.push({ time: candle.time, value: markedEquity });
      peak = Math.max(peak, markedEquity);
      maxDrawdownPct = Math.max(
        maxDrawdownPct,
        ((peak - markedEquity) / peak) * 100,
      );
      if (result !== "Open") break;
    }

    const netR = netRAt(exit);
    const pnl = result === "Open" ? 0 : positionRisk * netR;
    const unrealizedPnl =
      result === "Open" ? positionRisk * netR : 0;
    balance += pnl;
    trades.push({
      time: candles[entryIndex].time,
      side,
      entry,
      exit,
      lots,
      commissionUsd,
      netR,
      pnl,
      unrealizedPnl,
      result,
    });
    signalIndex = exitIndex + 1;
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
  const commissionPaidUsd = trades.reduce(
    (sum, trade) => sum + trade.commissionUsd,
    0,
  );
  if (equityCurve[equityCurve.length - 1]?.time !== candles[candles.length - 1].time) {
    equityCurve.push({
      time: candles[candles.length - 1].time,
      value: endingEquity,
    });
  }

  return {
    source,
    strategyName,
    enabledRules: Array.from(
      { length: 5 },
      (_, index) => enabledRules[index] ?? true,
    ),
    symbol,
    interval: "1H",
    requestedDays,
    startTime: candles[testStartIndex].time,
    endTime: candles[candles.length - 1].time,
    candleCount: candles.length - testStartIndex,
    inSampleCandleCount: testStartIndex,
    outOfSampleStartTime: candles[testStartIndex].time,
    outOfSampleCandleCount,
    startingBalance,
    endingBalance: balance,
    endingEquity,
    commissionPaidUsd,
    commissionPerLotPerSideUsd,
    spreadPips,
    slippagePips,
    totalReturnPct:
      ((endingEquity - startingBalance) / startingBalance) * 100,
    winRatePct:
      closedTrades.length === 0
        ? 0
        : (closedTrades.filter((trade) => trade.pnl > 0).length /
            closedTrades.length) *
          100,
    profitFactor: grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    maxDrawdownPct,
    trades,
    equityCurve,
  };
}
