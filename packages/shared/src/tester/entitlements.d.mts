export type PlanLimits = {
  label: string;
  pairs: readonly string[];
  entryTimeframes: readonly ("M15" | "H1" | "H4")[];
  historyDays: number;
  testsPerMonth: number | null;
  savedStrategies: number;
};

export declare const PLAN_LIMITS: Readonly<{ free: PlanLimits; pro: PlanLimits }>;
export declare const PLAN_IDS: readonly string[];
export declare function getPlanLimits(planId: string): PlanLimits;

export type Authorization =
  | { ok: true; sinceMs: number }
  | { ok: false; status: number; message: string };

export declare function authorizeCandleRequest(
  limits: PlanLimits,
  request: { symbol: string; timeframe: "M15" | "H1" | "H4" | "D1" },
  nowMs?: number,
): Authorization;

export declare function authorizeStrategy(
  limits: PlanLimits,
  definition: { entryTimeframe: "M15" | "H1" | "H4" },
  pairs: string[],
): { ok: true } | { ok: false; status: number; message: string };
