export declare const TIMEFRAMES: readonly ["M15", "H1", "H4", "D1", "W1"];
export declare const ENTRY_TIMEFRAMES: readonly ["M15", "H1", "H4"];
export declare const PAIRS: readonly ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];

export declare const LIMITS: Readonly<{
  maxSeries: number;
  maxPeriod: number;
  maxConditionDepth: number;
  maxConditionNodes: number;
  maxExits: number;
  maxOffset: number;
  maxNameLength: number;
  maxTimeStopCandles: number;
}>;

export type Timeframe = "M15" | "H1" | "H4" | "D1" | "W1";
export type EntryTimeframe = "M15" | "H1" | "H4";

export type SeriesDefinition = {
  type:
    | "price" | "ema" | "sma" | "rsi" | "atr" | "macd" | "stochastic"
    | "bollinger" | "donchian" | "highest" | "lowest" | "swing"
    | "structureTrend" | "pattern";
  timeframe?: Timeframe;
  [param: string]: string | number | undefined;
};

export type Operand = number | string | { series: string; offset?: number };

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { op: ">" | ">=" | "<" | "<=" | "crossesAbove" | "crossesBelow"; left: Operand; right: Operand }
  | { op: "between"; value: Operand; low: Operand; high: Operand }
  | { op: "rising" | "falling"; series: string; candles: number };

export type StrategyDefinition = {
  meta: { name: string; description?: string };
  entryTimeframe: EntryTimeframe;
  series: Record<string, SeriesDefinition>;
  entry: { long?: Condition; short?: Condition };
  stop:
    | { type: "atr"; multiple: number; period?: number; maxStopAtr?: number }
    | { type: "signalCandle"; bufferAtr?: number; maxStopAtr?: number }
    | { type: "swing"; longSeries?: string; shortSeries?: string; bufferAtr?: number; maxStopAtr?: number }
    | { type: "pips"; pips: number; maxStopAtr?: number };
  target:
    | { type: "rr"; r: number }
    | { type: "atr"; multiple: number }
    | { type: "level"; longSeries?: string; shortSeries?: string }
    | { type: "none" };
  exits?: { long?: Condition[]; short?: Condition[] };
  timeStopCandles?: number;
  filters?: {
    sessions?: Array<{ startHour: number; endHour: number }>;
    days?: number[];
    minRewardRisk?: number;
  };
  risk?: { riskPercent?: number; maxDailyLosses?: number };
};

export type ValidationError = { path: string; message: string };

export type ValidationResult =
  | { valid: true; errors: []; definition: StrategyDefinition }
  | { valid: false; errors: ValidationError[]; definition: null };

export declare const SERIES_TYPES: Readonly<Record<string, { params: Record<string, unknown> }>>;

export declare function validateStrategy(input: unknown): ValidationResult;
export declare function assertValidStrategy(input: unknown): StrategyDefinition;
export declare function canonicalizeStrategy(definition: unknown): string;
export declare function seriesWarmupCandles(
  series: Record<string, SeriesDefinition>,
): Record<string, number>;
