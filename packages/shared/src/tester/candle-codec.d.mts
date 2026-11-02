import type { DslCandle } from "../strategy-dsl/interpreter.mjs";

export type EncodedCandles = {
  count: number;
  times: number[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
};

export declare function encodeCandles(candles: DslCandle[]): EncodedCandles;
export declare function decodeCandles(payload: unknown): DslCandle[];
