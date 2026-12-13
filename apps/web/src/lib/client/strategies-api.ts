import type { Deployment, DeploymentEvent, DeploymentPerformance, MarketCheck, StrategySignal } from "@trademind/api/lib/strategy-runner/deployments-store";
import type { DeploymentTrade, ForwardTestTrade, StrategyRow } from "../server/strategies-flows";
import type { ForwardTestReport } from "@trademind/shared/strategy-runner/forward-report";
import { apiCall } from "./http";
import type { ChallengeState } from "@trademind/shared/prop/guard";
import type { PropRuleset } from "@trademind/shared/prop/rulesets";
import type { HealthPoint, StrategyHealth } from "@trademind/shared/strategy-runner/health";

export type { Deployment, DeploymentEvent, DeploymentPerformance, DeploymentTrade, ForwardTestTrade, MarketCheck, StrategyRow, StrategySignal };

export type StrategiesOverview = {
  strategies: StrategyRow[];
  orphanedDeployments: Array<{ deployment: Deployment; performance: DeploymentPerformance | null }>;
  limits: { activeDeployments: number; running: number; savedStrategies: number };
  /** Prop challenge progress by deployment id. */
  challenges: Record<string, ChallengeState>;
  propChallenge: "basic" | "full";
  /** Is each running strategy behaving like its test? (Strategy Health.) */
  health: Record<string, StrategyHealth & { curve?: HealthPoint[] }>;
  /** Whether the plan includes the live-versus-test chart. */
  healthChart: boolean;
};

export type DeploymentDetail = {
  deployment: Deployment;
  events: DeploymentEvent[];
  signals: StrategySignal[];
  trades: DeploymentTrade[];
  performance: DeploymentPerformance | null;
  runningRules: unknown;
  /** Set (why) when the rules are a Pro-only preset and this account has no Pro: both rule sets are then null. */
  rulesLocked?: string | null;
  savedRules: unknown;
  /** Live results against the test of the same rules (null only if the strategy vanished). */
  forwardTest: ForwardTestReport | null;
  checks: MarketCheck[];
  challenge: ChallengeState | null;
  propChallenge: "basic" | "full";
};

export type DeploymentChange =
  | { action: "pause"; reason?: string }
  | { action: "resume" }
  | { action: "stop" }
  | { action: "publish" }
  | { action: "set_instruments"; instruments: string[] }
  | { action: "set_mode"; mode: "signals" | "paper" }
  /** Moves a broker strategy to another connected account (or starts broker mode), keeping the given limits. */
  | { action: "set_mode"; mode: "broker"; brokerConnectionId: string; limits: { approval: "approve_each" | "auto"; maxRiskPercent: number; maxDailyLossPercent: number; maxOpenPositions: number; maxPerMarket: number; maxLeverage: number }; acceptLiveAgreement?: boolean }
  | { action: "set_limits"; limits: { approval: "approve_each" | "auto"; maxRiskPercent: number; maxDailyLossPercent: number; maxOpenPositions: number; maxPerMarket: number; maxLeverage: number } }
  | { action: "set_prop_challenge"; rulesetId: string | null; ruleset?: PropRuleset }
  | { action: "next_phase" };

export type SignalReview = {
  fit: "Clear example" | "Borderline" | "Weak example";
  summary: string;
  reasons: string[];
  riskFlags: string[];
};

export const strategiesApi = {
  review: (signalId: string) => apiCall<{ review: SignalReview; cached: boolean }>(`/api/signals/${signalId}/review`, { method: "POST" }),
  overview: () => apiCall<StrategiesOverview>("/api/strategies/overview"),
  forwardTrades: () => apiCall<{ trades: ForwardTestTrade[] }>("/api/strategies/forward-trades"),
  activate: (input: {
    strategyId: string;
    instruments: string[];
    mode: "signals" | "paper" | "broker";
    brokerConnectionId?: string;
    limits?: { approval: "approve_each" | "auto"; maxRiskPercent: number; maxDailyLossPercent: number; maxOpenPositions: number; maxPerMarket: number; maxLeverage: number };
    acceptLiveAgreement?: boolean;
  }) =>
    apiCall<{ deployment: Deployment }>("/api/deployments", { method: "POST", body: input }),
  detail: (id: string) => apiCall<DeploymentDetail>(`/api/deployments/${id}`),
  change: (id: string, change: DeploymentChange) =>
    apiCall<{ deployment: Deployment }>(`/api/deployments/${id}`, { method: "PATCH", body: change }),
  signals: (deploymentId?: string) =>
    apiCall<{ signals: StrategySignal[] }>(`/api/signals${deploymentId ? `?deployment=${deploymentId}` : ""}`),
};
