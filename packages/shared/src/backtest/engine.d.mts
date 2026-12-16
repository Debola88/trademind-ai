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
  /** Overnight financing so far; negative is a charge. */
  financingUsd: number;
  result: "Open" | "Closed";
  exitReason: "Stop" | "Target" | "Rule exit" | "Time stop" | "Weekend close" | null;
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
  /** Total financing across all trades; negative is a charge. */
  financingUsd: number;
  firstCandleTime: string | null;
  lastCandleTime: string | null;
  equityCurve: Array<{ time: string; value: number }>;
};

export type BacktestOptions = {
  symbol: string;
  entryCandles: DslCandle[];
  dailyCandles?: DslCandle[];
  marketCandles?: Record<string, { entry: DslCandle[]; daily?: DslCandle[] }>;
  prepared?: PreparedStrategy;
  startingBalance?: number;
  spreadPips?: number;
  slippagePips?: number;
  commissionPerLotPerSideUsd?: number;
  startMs?: number;
  endMs?: number;
  includeEquityCurve?: boolean;
  /** Charge overnight financing at each rollover using the instrument's rates. */
  chargeFinancing?: boolean;
  /** Mid prices keyed by symbol, e.g. { "EUR/USD": 1.08 }, for instruments not quoted in USD. */
  conversionRates?: Record<string, number>;
  /** As conversionRates, but looked up at each trade's entry time. */
  conversionRatesAt?: (timeMs: number) => Record<string, number> | undefined;
};

export declare function runStrategyBacktest(
  options: BacktestOptions & { compiled: CompiledStrategy },
): BacktestResult;

export declare function backtestDefinition(
  definition: unknown,
  options: BacktestOptions,
): BacktestResult;
