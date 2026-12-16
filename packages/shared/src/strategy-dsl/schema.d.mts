export declare const TIMEFRAMES: readonly ["M15", "H1", "H4", "D1", "W1"];
export declare const ENTRY_TIMEFRAMES: readonly ["M15", "H1", "H4", "D1"];
/** The original four FX pairs (legacy pages, free plan). All markets: INSTRUMENT_SYMBOLS. */
export declare const PAIRS: readonly string[];
export { INSTRUMENT_SYMBOLS, isInstrumentSymbol } from "../instruments/registry.mjs";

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
export type EntryTimeframe = "M15" | "H1" | "H4" | "D1";

export type SeriesDefinition = {
  type:
    | "price" | "ema" | "sma" | "rsi" | "atr" | "macd" | "stochastic"
    | "bollinger" | "donchian" | "highest" | "lowest" | "swing"
    | "structureTrend" | "pattern" | "ibs";
  timeframe?: Timeframe;
  /** Take this series' prices from another market (research only for now). */
  market?: string;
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
    | { type: "pips"; pips: number; maxStopAtr?: number }
    | { type: "points"; points: number; maxStopAtr?: number };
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
    /** Close open trades before the weekend close and do not open new ones into it. */
    avoidWeekendHold?: boolean;
    /** No entries this many minutes after a market reopens (gaps are common then). */
    avoidOpenGapMinutes?: number;
    /** No entries around the usual release times of major data (see news-windows.mjs). */
    avoidNews?: { events: Array<"us_morning" | "us_afternoon" | "uk_morning" | "euro_morning">; minutesBefore: number; minutesAfter: number };
    /**
     * Optional confirmation: enter only if the entry rules still hold this
     * many candles after the setup appeared (on every candle in between).
     */
    confirmCandles?: number;
  };
  risk?: { riskPercent?: number; maxDailyLosses?: number };
};

export type ValidationError = { path: string; message: string };

export type ValidationResult =
  | { valid: true; errors: []; definition: StrategyDefinition }
  | { valid: false; errors: ValidationError[]; definition: null };

export declare const SERIES_TYPES: Readonly<Record<string, { params: Record<string, unknown> }>>;

export declare function marketsUsed(definition: unknown): Array<{ market: string; needsEntry: boolean }>;
export type ValidateOptions = { crossMarket?: boolean };
export declare const REFERENCE_MARKETS: readonly string[];
export declare function validateStrategy(input: unknown, options?: ValidateOptions): ValidationResult;
export declare function assertValidStrategy(input: unknown, options?: ValidateOptions): StrategyDefinition;
export declare function canonicalizeStrategy(definition: unknown): string;
export declare function seriesWarmupCandles(
  series: Record<string, SeriesDefinition>,
): Record<string, number>;
