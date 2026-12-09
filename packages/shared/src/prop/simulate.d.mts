import type { PropPhase, PropRuleset } from "./rulesets.mjs";

export type TradeLog = { v: 1; base: number; rows: number[]; dropped: number };
export type LoggedTrade = { entryMs: number; exitMs: number; r: number };

export type ChallengeResult = {
  attempts: number;
  riskPct: number;
  passPct: number;
  failPct: { dailyLoss: number; maxLoss: number; time: number };
  failPctByPhase: number[];
  medianDaysToPass: number | null;
  slowDaysToPass: number | null;
  expectedAttempts: number | null;
  tradeCount: number;
  tradingDays: number;
};

export type RiskScanRow = { riskPct: number; passPct: number; failPct: ChallengeResult["failPct"]; medianDaysToPass: number | null };

export declare const TRADE_LOG_MAX: number;
export declare const RISK_STEPS: number[];
export declare function encodeTradeLog(
  trades: Array<{ entryTime: string; exitTime: string | null; netR: number; closedInWindow?: boolean }>,
): TradeLog | null;
export declare function decodeTradeLog(log: unknown): LoggedTrade[];
export declare function tradingDayIndex(timeMs: number, dayResetUtcHour: number): number;
export declare function tradingDays(trades: Array<{ exitMs: number; r: number }>, dayResetUtcHour: number): number[][];
export declare function seededRandom(seed: number): () => number;
export declare function playPhase(
  phase: PropPhase,
  nextDay: () => number[],
  options: { riskPct: number },
): { outcome: "passed" | "dailyLoss" | "maxLoss" | "time"; days: number };
export declare function simulateChallenge(input: {
  trades: Array<{ exitMs: number; r: number }>;
  ruleset: PropRuleset;
  riskPct: number;
  attempts?: number;
  seed?: number;
}): ChallengeResult | null;
export declare function scanRisk(input: {
  trades: Array<{ exitMs: number; r: number }>;
  ruleset: PropRuleset;
  attempts?: number;
  seed?: number;
  steps?: number[];
}): { rows: RiskScanRow[]; best: RiskScanRow } | null;
