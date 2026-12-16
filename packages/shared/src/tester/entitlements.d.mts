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
  /** basic: pass chance for the free preset only. full: every firm, custom rules, risk finder and Challenge Guard. */
  propChallenge: "basic" | "full";
  /** Alerts and trade approvals in Telegram. */
  telegramAlerts: boolean;
  /** The "Is it overfit?" check on a test result. */
  robustnessCheck: boolean;
  /** Several strategies replayed as one account, with sizing advice. */
  portfolioLab: boolean;
  /** Slippage and refused orders per broker account. */
  executionReport: boolean;
  /** The tester's parameter stability map. */
  stabilityMap: boolean;
  /** Strategy rules that read another market (a bond yield, gold, the S&P 500) as a signal. */
  crossMarketSignals: boolean;
  /** MetaTrader connected by login on CorraTrade's own MetaApi account. */
  metatraderLogin: boolean;
  metatraderAccounts: number;
  /** People who can be invited to share the plan. */
  teamSeats: number;
  /** MetaTrader logins a team member may add while their Pro comes only from the team. */
  teamMemberMetatraderAccounts: number;
  /** Trade journal insights shown; null for all. */
  journalInsights: number | null;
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
  request: { symbol: string; timeframe: "M15" | "H1" | "H4" | "D1"; purpose?: "market" | "conversion" | "signal" },
  nowMs?: number,
): Authorization;

export declare function authorizeStrategy(
  limits: PlanLimits,
  definition: { entryTimeframe: "M15" | "H1" | "H4" | "D1"; series?: unknown },
  pairs: string[],
): { ok: true } | { ok: false; status: number; message: string };

export type EditableLimitKey = "historyDays" | "testsPerMonth" | "savedStrategies" | "activeDeployments" | "translationsPerDay" | "metatraderAccounts" | "teamSeats" | "teamMemberMetatraderAccounts";
export type EditableSwitchKey = "metatraderLogin";
export type LimitOverrides = Partial<Record<"free" | "pro", Partial<Record<EditableLimitKey, number | null> & Record<EditableSwitchKey, boolean>>>>;
export declare const EDITABLE_SWITCHES: ReadonlyArray<{ key: EditableSwitchKey; label: string; note: string }>;
export declare const EDITABLE_LIMITS: ReadonlyArray<{ key: EditableLimitKey; label: string; min: number; max: number; nullable: boolean }>;
export declare function validateLimitOverrides(input: unknown): { ok: true; value: LimitOverrides } | { ok: false; error: string };
export declare function applyLimitOverrides(overrides: unknown): Readonly<{ free: PlanLimits; pro: PlanLimits }>;
