export declare const MIN_OVERRIDE_TRADES: number;
export declare const MIN_OVERRIDE_GAP_R: number;
export type OverrideWarning = { title: string; detail: string };
export type OverrideWarnings = { reject: OverrideWarning | null; manual: OverrideWarning | null };
export declare function overrideWarnings(
  trades: Array<{ r: number | null; fromStrategy: boolean; review: { followedPlan: string | null } | null }>,
  approvals?: { skipped: number; decided: number },
): OverrideWarnings;
