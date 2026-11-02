import type { TrendPullbackCandle, TrendPullbackSignal } from "./trend-pullback.mjs";

export declare const EMA_BREAKOUT_STRATEGY_VERSION: string;

export declare const EMA_BREAKOUT_DEFAULTS: Readonly<{
  emaPeriod: number;
  targetR: number;
  maxStopAtr: number;
  stopBufferAtr: number;
  pivotStrength: number;
}>;

export type EmaBreakoutVariant = "swing" | "day";

export declare const EMA_BREAKOUT_VARIANTS: Readonly<
  Record<EmaBreakoutVariant, { entryTimeframe: "H1" | "M15"; entryMs: number; lookback: number }>
>;

export declare function emaStrict(values: number[], period: number): Array<number | null>;

export declare function aggregateCandles(
  candles: TrendPullbackCandle[],
  bucketMs: number,
  sourceMs: number,
): TrendPullbackCandle[];

export declare function emaBreakoutExitTriggered(
  entryCandles: TrendPullbackCandle[],
  direction: "BUY" | "SELL",
  period?: number,
): boolean;

export declare function buildEmaBreakoutSignal(options: {
  symbol: string;
  variant?: EmaBreakoutVariant;
  dailyCandles?: TrendPullbackCandle[];
  entryCandles?: TrendPullbackCandle[];
  generatedAt?: string;
  accountRiskPercent?: number;
  options?: Partial<typeof EMA_BREAKOUT_DEFAULTS>;
}): Omit<TrendPullbackSignal, "trendTimeframe" | "entryTimeframe"> & {
  trendTimeframe: "W1+D1" | "H4+H1";
  entryTimeframe: "H1" | "M15";
  strategyVersion: string;
};
