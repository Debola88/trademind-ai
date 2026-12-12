import type { DslCandle } from "./interpreter.mjs";
import type { SeriesDefinition } from "./schema.mjs";

export declare function priceSeries(candles: DslCandle[], field: string): number[];
export declare function smaSeries(values: number[], period: number): Array<number | null>;
export declare function emaSeries(values: number[], period: number): Array<number | null>;
export declare function atrSeries(candles: DslCandle[], period: number): Array<number | null>;
export declare function rsiSeries(candles: DslCandle[], period: number): Array<number | null>;
export declare function structureTrendSeries(candles: DslCandle[], strength?: number): number[];
export declare function computeSeries(
  definition: SeriesDefinition,
  candles: DslCandle[],
): Array<number | null>;
/** Internal bar strength per candle: (close - low) / (high - low), 0 to 1; 0.5 when the candle has no range. */
export declare function ibsSeries(candles: DslCandle[]): number[];
