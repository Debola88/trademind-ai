import type { DslCandle } from "../strategy-dsl/interpreter.mjs";

export type WalkForwardCosts = {
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
};

export type WalkForwardTune = { path: string; values: Array<number | string> };

export type WalkForwardTradeRecord = {
  symbol: string;
  direction: "BUY" | "SELL";
  entryTime: string;
  exitTime: string | null;
  exitReason: string | null;
  netR: number;
  setting: number | string | null;
  closedInWindow: boolean;
};

export type WalkForwardFoldRecord = {
  testStart: string;
  testEnd: string;
  trainStart: string | null;
  chosen: number | string | null;
  trainTrades: number;
  trainAvgR: number | null;
  testTrades: number;
  testAvgR: number | null;
};

export type StrategyWalkForwardResult = {
  symbol: string;
  trainDays: number;
  testDays: number;
  tune: WalkForwardTune | null;
  folds: WalkForwardFoldRecord[];
  outOfSampleTrades: WalkForwardTradeRecord[];
  sensitivity: Array<{ value: number | string | null; trades: WalkForwardTradeRecord[] }>;
};

export declare function setDefinitionPath<T>(definition: T, path: string, value: unknown): T;
export declare function warmupMillis(definition: unknown): number;

export declare function runWalkForward(options: {
  definition: unknown;
  symbol: string;
  entryCandles: DslCandle[];
  dailyCandles?: DslCandle[];
  marketCandles?: Record<string, { entry: DslCandle[]; daily?: DslCandle[] }>;
  costs: WalkForwardCosts;
  testDays?: number;
  trainDays?: number;
  tune?: WalkForwardTune | null;
  minTrainTrades?: number;
  startingBalance?: number;
  /** Charge overnight financing using the instrument's rates. */
  chargeFinancing?: boolean;
  /** Exchange rates at a moment, for instruments not quoted in USD. */
  conversionRatesAt?: (timeMs: number) => Record<string, number> | undefined;
}): StrategyWalkForwardResult;
