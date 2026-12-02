export type PlanLimits = {
  label: string;
  /** Instrument symbols the plan may test. */
  pairs: readonly string[];
  assetClasses: readonly import("../instruments/registry.mjs").AssetClass[];
  entryTimeframes: readonly ("M15" | "H1" | "H4" | "D1")[];
  historyDays: number;
  testsPerMonth: number | null;
  savedStrategies: number;
  /** Strategies running live (signals or paper trades) at the same time. */
  activeDeployments: number;
  /** Strategies described in words and translated by the AI each UTC day; null for admins (unlimited). */
  translationsPerDay: number | null;
};

export declare const PLAN_LIMITS: Readonly<{ free: PlanLimits; pro: PlanLimits }>;
export declare const ADMIN_LIMITS: PlanLimits;
export declare const PLAN_IDS: readonly string[];
export declare function getPlanLimits(planId: string): PlanLimits;

export type Authorization =
  | { ok: true; sinceMs: number }
  | { ok: false; status: number; message: string };

export declare function authorizeCandleRequest(
  limits: PlanLimits,
  request: { symbol: string; timeframe: "M15" | "H1" | "H4" | "D1"; purpose?: "market" | "conversion" },
  nowMs?: number,
): Authorization;

export declare function authorizeStrategy(
  limits: PlanLimits,
  definition: { entryTimeframe: "M15" | "H1" | "H4" | "D1" },
  pairs: string[],
): { ok: true } | { ok: false; status: number; message: string };
