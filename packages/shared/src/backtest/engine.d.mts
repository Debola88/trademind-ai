import type { CompiledStrategy, DslCandle, PreparedStrategy } from "../strategy-dsl/interpreter.mjs";

export type BacktestTrade = {
  symbol: string;
  direction: "BUY" | "SELL";
  signalTime: string;
  entryTime: string;
  entry: number;
  stopLoss: number;
  takeProfit: number | null;
  lots: number;
  commissionUsd: number;
  result: "Open" | "Closed";
  exitReason: "Stop" | "Target" | "Rule exit" | "Time stop" | null;
  exitTime: string | null;
  exit: number;
  pnl: number;
  netR: number;
};

export type BacktestResult = {
  symbol: string;
  trades: BacktestTrade[];
  totalTrades: number;
  closedTrades: number;
  winRatePct: number;
  avgR: number;
  profitFactor: number | null;
  totalReturnPct: number;
  maxDrawdownPct: number;
  startingBalance: number;
  endingBalance: number;
  endingEquity: number;
  commissionPaidUsd: number;
  firstCandleTime: string | null;
  lastCandleTime: string | null;
  equityCurve: Array<{ time: string; value: number }>;
};

export type BacktestOptions = {
  symbol: string;
  entryCandles: DslCandle[];
  dailyCandles?: DslCandle[];
  prepared?: PreparedStrategy;
  startingBalance?: number;
  spreadPips?: number;
  slippagePips?: number;
  commissionPerLotPerSideUsd?: number;
  startMs?: number;
  endMs?: number;
  includeEquityCurve?: boolean;
};

export declare function runStrategyBacktest(
  options: BacktestOptions & { compiled: CompiledStrategy },
): BacktestResult;

export declare function backtestDefinition(
  definition: unknown,
  options: BacktestOptions,
): BacktestResult;
