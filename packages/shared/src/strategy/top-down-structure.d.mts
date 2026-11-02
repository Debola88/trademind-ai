import type { TrendPullbackCandle, TrendPullbackSignal } from "./trend-pullback.mjs";

export declare const TOP_DOWN_STRUCTURE_STRATEGY_VERSION: string;

export declare const TOP_DOWN_DEFAULTS: Readonly<{
  pivotStrength: number;
  minZoneTouches: number;
  zoneToleranceDailyAtr: number;
  zoneLookbackDays: number;
  stopBufferEntryAtr: number;
  minRewardRisk: number;
  minDailyCandles: number;
}>;

export type MarketStructure = {
  trend: "BULLISH" | "BEARISH" | null;
  high: number | null;
  low: number | null;
};

export declare function aggregateWeeklyCandles(
  dailyCandles: TrendPullbackCandle[],
): TrendPullbackCandle[];

export declare function findBodySwings(
  candles: TrendPullbackCandle[],
  strength?: number,
): {
  highs: Array<{ index: number; level: number }>;
  lows: Array<{ index: number; level: number }>;
};

export declare function analyzeMarketStructure(
  candles: TrendPullbackCandle[],
  strength?: number,
): MarketStructure;

export declare function analyzeStructureSeries(
  candles: TrendPullbackCandle[],
  strength?: number,
): MarketStructure[];

export declare function findAreasOfInterest(
  levels: number[],
  options: {
    tolerance: number;
    minTouches: number;
    rangeLow: number;
    rangeHigh: number;
    price: number;
  },
): Array<{ low: number; high: number; touches: number }>;

export declare function buildTopDownStructureSignal(options: {
  symbol: string;
  dailyCandles: TrendPullbackCandle[];
  h1Candles?: TrendPullbackCandle[];
  generatedAt?: string;
  accountRiskPercent?: number;
  options?: Partial<typeof TOP_DOWN_DEFAULTS>;
}): Omit<TrendPullbackSignal, "trendTimeframe"> & {
  trendTimeframe: "W1+D1";
  strategyVersion: string;
};
