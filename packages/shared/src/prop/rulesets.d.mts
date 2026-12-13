export type PropPhase = {
  name: string;
  /** Profit needed to pass, % of the initial balance. */
  profitTargetPct: number;
  /** Most the account may lose within one trading day, % of the initial balance. */
  maxDailyLossPct: number;
  /** Most the account may lose overall, % of the initial balance. */
  maxLossPct: number;
  /** static: the floor stays at initial - maxLoss. trailing: it follows the highest end-of-day balance until it reaches the initial balance. */
  maxLossType: "static" | "trailing";
  minTradingDays: number;
  /** Days that close at least PROFITABLE_DAY_MIN_PCT of the initial balance. */
  minProfitableDays: number;
  /** Trading days allowed, or null for no time limit. */
  maxDays: number | null;
  /** The best day may be at most this share of the total profit (consistency rule), or null. */
  bestDayMaxSharePct: number | null;
};

export type PropRuleset = {
  id: string;
  firm: string;
  name: string;
  dayResetUtcHour: number;
  /** "futures": a futures firm CorraTrade cannot trade on; simulator only, not Challenge Guard. */
  venue?: "futures";
  /** Shown with the rules (what the simulation stands in for, automation limits). */
  note?: string;
  phases: PropPhase[];
  checkedOn: string | null;
};

export declare const PROP_RULES_CHECKED_ON: string;
export declare const PROP_RULESETS: PropRuleset[];
export declare const FREE_PROP_RULESET_ID: string;
export declare const PROFITABLE_DAY_MIN_PCT: number;
export declare function propRuleset(id: string): PropRuleset | null;
export declare function normalizeRuleset(input: unknown): PropRuleset | null;
