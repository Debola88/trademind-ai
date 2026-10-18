import type { MarketCandle } from "./trademind-types";

export const londonMomentumRuleDefinitions: Array<{
  name: string;
  description: string;
}>;

export function evaluateLondonMomentumRules(options: {
  candles: MarketCandle[];
  signalIndex: number;
  ema20: number;
  ema50: number;
  enabledRules: boolean[];
}): {
  direction: "BUY" | "SELL" | "WAIT";
  enabledCount: number;
  passed: number;
  longChecks: boolean[];
  shortChecks: boolean[];
};
