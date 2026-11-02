import type { GoLiveGate, MonteCarloRisk, RSummary } from "../strategy-validation.mjs";
import type { StrategyWalkForwardResult } from "./walk-forward.mjs";

export type ReportRow = { key: string; summary: RSummary };

export type StrategyReport = {
  tradeCount: number;
  foldCount: number;
  openAtWindowEnd: number;
  pooled: RSummary;
  gate: GoLiveGate;
  monteCarlo: MonteCarloRisk | null;
  byPair: Array<ReportRow & { folds: number }>;
  byExitReason: Array<ReportRow & { sharePct: number }>;
  bySession: ReportRow[];
  byMonth: ReportRow[];
  byDirection: ReportRow[];
  sensitivity: Array<{ value: number | string | null; summary: RSummary }>;
};

export declare function sessionOf(entryTime: string): string;

export declare function buildReport(
  results: StrategyWalkForwardResult[],
  options?: { monteCarloRuns?: number; riskPercent?: number },
): StrategyReport;
