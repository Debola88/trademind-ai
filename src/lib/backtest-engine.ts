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

function londonHour(time: string) {
  const isoTime = time.replace(" ", "T");
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
    ? isoTime
    : `${isoTime}Z`;
  const date = new Date(normalized);

  if (!Number.isFinite(date.getTime())) {
    throw new Error(`Invalid candle timestamp: ${time}`);
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);

  return {
    weekday,
    hour,
  };
}

function pipSize(symbol: string) {
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
}

export function runLondonMomentumPullback(
  options: BacktestOptions,
): BacktestResult {
  const {
    symbol,
    source,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
    enabledRules,
    requestedDays,
  } = options;
  const candles = [...options.candles].sort((a, b) =>
    a.time.localeCompare(b.time),
  );

  if (![7, 30, 90].includes(requestedDays)) {
    throw new Error("Choose a supported history period.");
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
  const testStartIndex = Math.floor(candles.length * 0.7);
  if (testStartIndex < 50 || candles.length - testStartIndex < 60) {
    throw new Error(
      `At least 200 hourly candles are required for a 70/30 in-sample/out-of-sample split; received ${candles.length}.`,
    );
  }
  if (
    candles.some(
      (candle) =>
        !candle.time ||
        ![candle.open, candle.high, candle.low, candle.close].every(
          (price) => Number.isFinite(price) && price > 0,
        ) ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high),
    )
  ) {
    throw new Error("Historical data contains invalid candle values.");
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
  const enabled = (index: number) => enabledRules[index] ?? true;

  for (let signalIndex = firstEntryIndex; signalIndex < candles.length - 1; ) {
    const signal = candles[signalIndex];
    const previous = candles[signalIndex - 1];
    const session = londonHour(signal.time);
    const isLondonSession =
      session.weekday !== "Sat" &&
      session.weekday !== "Sun" &&
      session.hour >= 7 &&
      session.hour < 11;
    const trendUp = fastEma[signalIndex] > slowEma[signalIndex];
    const trendDown = fastEma[signalIndex] < slowEma[signalIndex];
    const longPullback =
      signal.low <= fastEma[signalIndex] &&
      signal.close > fastEma[signalIndex];
    const shortPullback =
      signal.high >= fastEma[signalIndex] &&
      signal.close < fastEma[signalIndex];
    const recentCandles = candles.slice(signalIndex - 5, signalIndex);
    const sweptLow =
      signal.low < Math.min(...recentCandles.map((candle) => candle.low)) &&
      signal.close > previous.close;
    const sweptHigh =
      signal.high > Math.max(...recentCandles.map((candle) => candle.high)) &&
      signal.close < previous.close;
    const bullishConfirmation =
      signal.close > signal.open && signal.close > fastEma[signalIndex];
    const bearishConfirmation =
      signal.close < signal.open && signal.close < fastEma[signalIndex];
    const directionUp = enabled(0)
      ? trendUp
      : signal.close > slowEma[signalIndex];
    const directionDown = enabled(0)
      ? trendDown
      : signal.close < slowEma[signalIndex];
    const longSignal =
      directionUp &&
      (!enabled(1) || isLondonSession) &&
      (!enabled(2) || longPullback) &&
      (!enabled(3) || sweptLow) &&
      (!enabled(4) || bullishConfirmation);
    const shortSignal =
      directionDown &&
      (!enabled(1) || isLondonSession) &&
      (!enabled(2) || shortPullback) &&
      (!enabled(3) || sweptHigh) &&
      (!enabled(4) || bearishConfirmation);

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
      const stopGapped =
        side === "Long" ? candle.open <= stop : candle.open >= stop;
      const targetGapped =
        side === "Long" ? candle.open >= target : candle.open <= target;
      const stopTouched = stopGapped ||
        (side === "Long" ? candle.low <= stop : candle.high >= stop);
      const targetTouched = targetGapped ||
        (side === "Long" ? candle.high >= target : candle.low <= target);

      if (stopTouched) {
        exit = stopGapped ? candle.open : stop;
        exitIndex = i;
        result = "Stop";
      } else if (targetTouched) {
        exit = targetGapped ? candle.open : target;
        exitIndex = i;
        result = "Target";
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
    symbol,
    interval: "1H",
    requestedDays,
    startTime: candles[testStartIndex].time,
    endTime: candles[candles.length - 1].time,
    candleCount: candles.length - testStartIndex,
    inSampleCandleCount: testStartIndex,
    outOfSampleStartTime: candles[testStartIndex].time,
    outOfSampleCandleCount: candles.length - testStartIndex,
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
