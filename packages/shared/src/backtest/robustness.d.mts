export type RobustnessCheck = { id: "luck" | "best" | "costs" | "halves" | "nearby"; label: string; passed: boolean; detail: string };
export type RobustnessResult = {
  verdict: "robust" | "fragile" | "overfit" | "unknown";
  checks: RobustnessCheck[];
  /** The failed check that matters most, or null when none failed. */
  reason: string | null;
  trades: number;
};

export declare const BEST_TRADES_SHARE: number;
export declare const COST_STRESS: number;
export declare function normalQuantile(p: number): number;
export declare function withoutBestTrades(rValues: number[], share?: number): { removed: number; avgR: number } | null;
export declare function halves(trades: Array<{ exitMs: number; r: number }>): { firstAvgR: number; secondAvgR: number } | null;
export declare function luckCheck(rValues: number[], versionsTried: number): { t: number; required: number; tries: number; passed: boolean } | null;
export declare function nearbySettings(
  sensitivity: Array<{ value: unknown; summary: { trades: number; avgR: number | null } }> | undefined,
): { tried: number; positive: number; share: number } | null;
export declare function robustnessVerdict(input: {
  trades: Array<{ exitMs: number; r: number }>;
  sensitivity?: Array<{ value: unknown; summary: { trades: number; avgR: number | null } }>;
  versionsTried: number;
  /** The higher-costs re-run's average R: null when it took no trades; undefined when it was not run. */
  stressedAvgR?: number | null;
}): RobustnessResult;
