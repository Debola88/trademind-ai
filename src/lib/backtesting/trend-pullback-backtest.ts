export type TrendBacktestTrade = {
  symbol: string;
  direction: "BUY" | "SELL";
  entryTime: string;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  result: "Target" | "Stop" | "Open";
  exitTime: string | null;
  exit: number | null;
  pnl: number;
  netR: number;
};

export type TrendBacktestSummary = {
  symbol: string;
  totalTrades: number;
  closedTrades: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  trades: TrendBacktestTrade[];
};

function ema(values: number[], period: number) {
  if (values.length === 0) return [];
  const multiplier = 2 / (period + 1);
  const output: number[] = new Array(values.length).fill(NaN);
  let average = values.slice(0, Math.min(period, values.length)).reduce((sum, value) => sum + value, 0) / Math.min(period, values.length);

  for (let index = 0; index < values.length; index += 1) {
    if (index < Math.min(period, values.length) - 1) {
      continue;
    }
    if (index === Math.min(period, values.length) - 1) {
      output[index] = average;
      continue;
    }
    average = (values[index] - average) * multiplier + average;
    output[index] = average;
  }

  return output;
}

function atr(candles: Array<{ high: number; low: number; close: number }>, period = 14) {
  const window = candles.slice(-period);
  if (window.length === 0) return 0;

  let total = 0;
  for (let index = 0; index < window.length; index += 1) {
    const candle = window[index];
    const previousClose = index === 0 ? window[0].close : window[index - 1].close;
    total += Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  }

  return total / window.length;
}

function toTimestamp(value: string) {
  const isoTime = value.replace(" ", "T");
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime) ? isoTime : `${isoTime}Z`;
  return Date.parse(normalized);
}

function resolveTrend(dailyCandles: Array<{ close: number; time: string }>) {
  if (dailyCandles.length < 200) {
    return "WAIT";
  }

  const dailyClose = dailyCandles.map((candle) => candle.close);
  const ema50 = ema(dailyClose, 50).at(-1) ?? null;
  const ema200 = ema(dailyClose, 200).at(-1) ?? null;
  const currentClose = dailyCandles.at(-1)?.close ?? null;

  if (currentClose == null || ema50 == null || ema200 == null) {
    return "WAIT";
  }
  if (currentClose > ema200 && ema50 > ema200) return "BUY";
  if (currentClose < ema200 && ema50 < ema200) return "SELL";
  return "WAIT";
}

export function runTrendPullbackBacktest({
  symbol,
  dailyCandles,
  hourlyCandles,
  startingBalance,
  spreadPips,
  slippagePips,
  commissionPerLotPerSideUsd,
}: {
  symbol: string;
  dailyCandles: Array<{ time: string; open: number; high: number; low: number; close: number }>;
  hourlyCandles: Array<{ time: string; open: number; high: number; low: number; close: number }>;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
}): TrendBacktestSummary {
  if (!dailyCandles.length || !hourlyCandles.length) {
    return {
      symbol,
      totalTrades: 0,
      closedTrades: 0,
      winRatePct: 0,
      totalReturnPct: 0,
      avgR: 0,
      profitFactor: null,
      maxDrawdownPct: 0,
      trades: [],
    };
  }

  const trend = resolveTrend(dailyCandles);
  const trades: TrendBacktestTrade[] = [];
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;

  const hourly = [...hourlyCandles].sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
  const recentWindow = hourly.slice(-30);
  const ema20 = ema(recentWindow.map((candle) => candle.close), 20).at(-1) ?? recentWindow.at(-1)?.close ?? hourly.at(-1)?.close ?? 0;
  const atrValue = atr(recentWindow, 14);

  if (trend === "WAIT") {
    return {
      symbol,
      totalTrades: 0,
      closedTrades: 0,
      winRatePct: 0,
      totalReturnPct: 0,
      avgR: 0,
      profitFactor: null,
      maxDrawdownPct: 0,
      trades: [],
    };
  }

  const direction = trend === "BUY" ? "BUY" : "SELL";
  const entryCandle = hourly.at(-1);
  if (!entryCandle) {
    return {
      symbol,
      totalTrades: 0,
      closedTrades: 0,
      winRatePct: 0,
      totalReturnPct: 0,
      avgR: 0,
      profitFactor: null,
      maxDrawdownPct: 0,
      trades: [],
    };
  }

  const entry = direction === "BUY" ? entryCandle.close : entryCandle.close;
  const stopLoss = direction === "BUY"
    ? Math.min(...recentWindow.map((candle) => candle.low), ema20) - atrValue * 0.75
    : Math.max(...recentWindow.map((candle) => candle.high), ema20) + atrValue * 0.75;
  const riskDistance = Math.max(Math.abs(entry - stopLoss), 0.0000001);
  const takeProfit = direction === "BUY" ? entry + riskDistance * 2 : entry - riskDistance * 2;

  const trade: TrendBacktestTrade = {
    symbol,
    direction,
    entryTime: entryCandle.time,
    entry,
    stopLoss,
    takeProfit,
    result: "Open",
    exitTime: null,
    exit: null,
    pnl: 0,
    netR: 0,
  };

  let exitPrice = entry;
  let exitResult: "Target" | "Stop" | "Open" = "Open";
  let exitTime: string | null = null;

  for (const candle of hourly) {
    const isTargetHit = direction === "BUY"
      ? candle.high >= takeProfit
      : candle.low <= takeProfit;
    const isStopHit = direction === "BUY"
      ? candle.low <= stopLoss
      : candle.high >= stopLoss;

    if (isStopHit) {
      exitPrice = stopLoss;
      exitResult = "Stop";
      exitTime = candle.time;
      break;
    }
    if (isTargetHit) {
      exitPrice = takeProfit;
      exitResult = "Target";
      exitTime = candle.time;
      break;
    }
  }

  if (exitResult !== "Open") {
    const pnl = direction === "BUY"
      ? (exitPrice - entry) * 100000
      : (entry - exitPrice) * 100000;
    const tradeCost = ((spreadPips + slippagePips * 2) / 10_000) * 100000;
    const netR = ((pnl - tradeCost) / Math.max(1, riskDistance * 100000)) || 0;
    const finalPnl = pnl - tradeCost - commissionPerLotPerSideUsd;

    balance += finalPnl;
    peak = Math.max(peak, balance);
    maxDrawdownPct = Math.max(maxDrawdownPct, ((peak - balance) / peak) * 100);

    trade.result = exitResult;
    trade.exit = exitPrice;
    trade.exitTime = exitTime;
    trade.pnl = finalPnl;
    trade.netR = netR;
    trades.push(trade);
  }

  const closedTrades = trades.filter((trade) => trade.result !== "Open");
  const grossProfit = closedTrades.filter((trade) => trade.pnl > 0).reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(closedTrades.filter((trade) => trade.pnl < 0).reduce((sum, trade) => sum + trade.pnl, 0));
  const totalReturnPct = ((balance - startingBalance) / startingBalance) * 100;
  const winRatePct = closedTrades.length === 0 ? 0 : (closedTrades.filter((trade) => trade.pnl > 0).length / closedTrades.length) * 100;
  const avgR = closedTrades.length === 0 ? 0 : closedTrades.reduce((sum, trade) => sum + trade.netR, 0) / closedTrades.length;
  const profitFactor = grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss;

  return {
    symbol,
    totalTrades: trades.length,
    closedTrades: closedTrades.length,
    winRatePct,
    totalReturnPct,
    avgR,
    profitFactor,
    maxDrawdownPct,
    trades,
  };
}
