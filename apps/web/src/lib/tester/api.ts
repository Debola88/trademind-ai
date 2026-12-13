import type { StrategyPreset } from "@trademind/shared/strategy-dsl/presets";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import type { RunSummary, SavedStrategy } from "@trademind/api/lib/tester-store";
import type { CurvePoint } from "./format";

// Browser-side wrappers for the tester API. Every failure becomes an Error
// carrying the server's own message, so the page can show it as-is.

export type { RunSummary, SavedStrategy };

/** A report as stored: the computed report plus a small running-total curve. */
export type StoredReport = StrategyReport & { curve?: CurvePoint[] };

export type Usage = { used: number; limit: number | null; planId: string; planLabel: string };

export type StoredRun = {
  id: string;
  status: string;
  pairs: string[];
  settings: { testDays?: number } | null;
  report: StoredReport | null;
  error: string | null;
  createdAt: string;
  definition: unknown;
  /** Set when its rules are a Pro-only preset and this account has no Pro: definition is then null. */
  locked?: string;
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string"
        ? (body as { error: string }).error
        : `The request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

const json = (value: unknown) => JSON.stringify(value);

/** The server takes at most 100 KB; the packed trade log is the only part that can be left out. */
const UPLOAD_LIMIT_BYTES = 95_000;
export function withinUploadLimit<T extends { report: StoredReport } | { error: string }>(outcome: T): T {
  if (!("report" in outcome) || !outcome.report.tradeLog) return outcome;
  if (new Blob([JSON.stringify(outcome)]).size <= UPLOAD_LIMIT_BYTES) return outcome;
  return { ...outcome, report: { ...outcome.report, tradeLog: null } };
}

export const testerApi = {
  listStrategies: () => call<{ strategies: SavedStrategy[]; limit: number | null }>("/api/tester/strategies"),
  saveStrategy: (definition: unknown) =>
    call<{ strategy: SavedStrategy }>("/api/tester/strategies", { method: "POST", body: json({ definition }) }),
  updateStrategy: (id: string, definition: unknown) =>
    call<{ strategy: SavedStrategy }>(`/api/tester/strategies/${id}`, { method: "PUT", body: json({ definition }) }),
  deleteStrategy: (id: string) => call<{ success: true }>(`/api/tester/strategies/${id}`, { method: "DELETE" }),
  /** A Pro-only preset with its rules (Pro accounts only; the browser bundle never contains them). */
  getProPreset: (id: string) => call<{ preset: StrategyPreset }>(`/api/tester/presets/${encodeURIComponent(id)}`),

  listRuns: () => call<{ runs: RunSummary[]; usage: Usage }>("/api/tester/runs"),
  getRun: (id: string) => call<{ run: StoredRun }>(`/api/tester/runs/${id}`),
  startRun: (input: { definition: unknown; pairs: string[]; testDays: number; strategyId?: string | null }) =>
    call<{ runId: string; used: number; limit: number | null }>("/api/tester/runs", {
      method: "POST",
      body: json(input),
    }),
  /** Registers the hidden higher-costs re-run of the overfit check (Pro). */
  startCheckRun: (input: { definition: unknown; pairs: string[]; testDays: number; strategyId?: string | null }) =>
    call<{ runId: string; versionsTried: number }>("/api/tester/runs", {
      method: "POST",
      body: json({ ...input, check: "costs" }),
    }),
  /** Registers the hidden run the parameter stability map downloads prices under (Pro). */
  startGridRun: (input: { definition: unknown; pairs: string[]; testDays: number; strategyId?: string | null }) =>
    call<{ runId: string; versionsTried: number }>("/api/tester/runs", {
      method: "POST",
      body: json({ ...input, check: "grid" }),
    }),
  completeRun: (id: string, outcome: { report: StoredReport } | { error: string }) =>
    call<{ success: true }>(`/api/tester/runs/${id}/complete`, { method: "POST", body: json(withinUploadLimit(outcome)) }),
};
