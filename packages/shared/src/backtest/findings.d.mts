import type { StrategyReport } from "./report.mjs";

export type ReportFinding = { id: string; tone: "good" | "warn" | "info"; title: string; detail: string; action?: string };

export declare const MIN_GROUP_TRADES: number;
export declare const MAX_FINDINGS: number;
export declare function reportFindings(
  report: StrategyReport,
  trades?: Array<{ entryMs: number; exitMs: number; r: number }>,
): ReportFinding[];
