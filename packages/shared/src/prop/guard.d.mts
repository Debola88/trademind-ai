import type { PropRuleset } from "./rulesets.mjs";

export type ChallengeSetup = { ruleset: PropRuleset; phaseIndex: number; riskPct: number; bufferPct: number; startedAt: string };

export type ChallengeState = {
  phaseName: string;
  phaseIndex: number;
  phaseCount: number;
  profitPct: number;
  targetPct: number;
  lossTodayPct: number;
  dailyLimitPct: number;
  dailyRoomPct: number;
  floorPct: number;
  /** The firm's max loss, % of the initial balance. */
  maxLossPct: number;
  maxLossRoomPct: number;
  tradedDays: number;
  minTradingDays: number;
  profitableDays: number;
  minProfitableDays: number;
  breached: boolean;
  targetReached: boolean;
  trades: number;
};

export type GuardDecision =
  | { action: "allow" }
  | { action: "skip"; kind: "daily"; reason: string }
  | { action: "pause"; kind: "breached" | "target" | "max_loss"; reason: string };

export declare const DEFAULT_BUFFER_PCT: number;
export declare function normalizeChallengeSetup(input: unknown): ChallengeSetup | null;
export declare function challengeState(input: {
  setup: ChallengeSetup;
  trades: Array<{ closedMs: number; r: number }>;
  openTrades?: number;
  nowMs: number;
}): ChallengeState;
export declare function guardDecision(state: ChallengeState, input: { newRiskPct: number }): GuardDecision;
