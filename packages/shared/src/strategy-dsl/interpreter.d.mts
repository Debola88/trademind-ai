import type { StrategyDefinition } from "./schema.mjs";

export type DslCandle = { time: string; open: number; high: number; low: number; close: number };

export type DslSignal = {
  direction: "BUY" | "SELL";
  signalIndex: number;
  signalTime: string;
  entryReference: number;
  stopLoss: number;
  takeProfit: number | null;
  riskReward: number | null;
};

export type PreparedStrategy = {
  length: number;
  entryCandles: DslCandle[];
  seriesValue(name: string, index: number, offset?: number): number | null;
  entry(index: number): DslSignal | null;
  exit(index: number, direction: "BUY" | "SELL"): boolean;
  timeStopCandles: number | null;
  /** Close before the weekend close and do not enter into it (engine applies it). */
  avoidWeekendHold: boolean;
  riskPercent: number;
  maxDailyLosses: number | null;
};

export type CompiledStrategy = {
  definition: StrategyDefinition;
  entryTimeframe: "M15" | "H1" | "H4";
  entryMs: number;
  prepare(options: {
    entryCandles: DslCandle[];
    dailyCandles?: DslCandle[];
    pipSize?: number;
  }): PreparedStrategy;
};

export declare function defaultPipSize(symbol: string): number;
export declare function compileStrategy(input: unknown): CompiledStrategy;
