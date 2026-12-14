import type { AuthUser } from "@trademind/api/lib/auth";
import { getPool } from "@trademind/api/lib/market-data-store";
import {
  createSharedReport,
  listSharedReports,
  revokeSharedReport,
  ShareLimitError,
  type SharedReportSnapshot,
} from "@trademind/api/lib/shared-reports";
import { assertValidStrategy } from "@trademind/shared/strategy-dsl/schema";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import type { StrategyWalkForwardResult } from "@trademind/shared/backtest/walk-forward";
import { cumulativeR, downsampleCurve } from "../tester/format";
import type { FlowResult } from "./account-flows";
import { runServerTestFull, summarize, VERIFY_TIME_LIMIT_MS } from "./verified-test";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RunRow = { run_id: string; pairs: string[]; settings: { testDays?: number }; definition: unknown };

export type ShareDeps = {
  findRun: (userId: string, runId: string) => Promise<RunRow | null>;
  runTest: (user: Pick<AuthUser, "plan" | "role" | "permissions">, row: RunRow, signal: AbortSignal) => Promise<{ report: StrategyReport; results: StrategyWalkForwardResult[] }>;
  create: typeof createSharedReport;
  list: typeof listSharedReports;
  revoke: typeof revokeSharedReport;
  now: () => Date;
};

const realDeps: ShareDeps = {
  async findRun(userId, runId) {
    const result = await getPool().query<RunRow>(
      `SELECT r.id AS run_id, r.pairs, r.settings, v.definition
         FROM tester_runs AS r JOIN tester_strategy_versions AS v ON v.id = r.version_id
        WHERE r.id = $1 AND r.user_id = $2 AND r.status = 'completed' AND COALESCE(r.settings->>'check', '') = ''`,
      [runId, userId],
    );
    return result.rows[0] ?? null;
  },
  runTest: (user, row, signal) => runServerTestFull(user, { ...row, server_check: null }, signal),
  create: createSharedReport,
  list: listSharedReports,
  revoke: revokeSharedReport,
  now: () => new Date(),
};

/** What the page shows beside the numbers, so a result is read against what it was charged. */
export const COSTS_NOTE = "Typical spread and slippage for each market, commission and overnight financing were taken out of every trade.";

/** The snapshot a public page shows: only what the server's own re-run produced. */
export function buildSnapshot(report: StrategyReport, results: StrategyWalkForwardResult[], testedAt: string): SharedReportSnapshot {
  const check = summarize(report, testedAt);
  return {
    summary: {
      trades: check.trades ?? check.tradeCount,
      winRatePct: check.winRatePct ?? null,
      avgR: check.avgR,
      ciLowR: check.ciLowR ?? null,
      ciHighR: check.ciHighR ?? null,
      profitFactor: check.profitFactor,
      gatePassed: check.gatePassed,
      testedAt,
    },
    checks: (report.gate?.checks ?? []).map((item) => ({ label: String(item.label), passed: Boolean(item.passed), actual: String(item.actual) })),
    curve: downsampleCurve(cumulativeR(results), 200),
    costsNote: COSTS_NOTE,
  };
}

/**
 * Makes a public link to a finished test. The numbers are not the browser's:
 * the server runs the test again and publishes only its own results. The
 * strategy's rules are never published.
 */
const attempts = new Map<string, number[]>();
const running = new Set<string>();
/** Re-running a test is expensive: one at a time per person, and a few an hour, whether or not they succeed. */
export const SHARE_ATTEMPTS_PER_HOUR = 12;

export async function shareReportFlow(user: AuthUser, body: unknown, deps: ShareDeps = realDeps): Promise<FlowResult> {
  if (running.has(user.id)) return { status: 429, body: { error: "Another report is still being checked. Wait for it to finish." } };
  const now = deps.now().getTime();
  const recent = (attempts.get(user.id) ?? []).filter((at) => now - at < 3_600_000);
  if (recent.length >= SHARE_ATTEMPTS_PER_HOUR) return { status: 429, body: { error: "You have tried to share a lot of reports this hour. Try again later." } };
  recent.push(now);
  attempts.set(user.id, recent);
  running.add(user.id);
  try {
    return await shareReport(user, body, deps);
  } finally {
    running.delete(user.id);
  }
}

async function shareReport(user: AuthUser, body: unknown, deps: ShareDeps): Promise<FlowResult> {
  const runId = typeof (body as { runId?: unknown } | null)?.runId === "string" ? (body as { runId: string }).runId : "";
  if (!UUID.test(runId)) return { status: 400, body: { error: "Choose a finished test to share." } };
  const row = await deps.findRun(user.id, runId);
  if (!row) return { status: 404, body: { error: "That finished test was not found. If it only just finished, wait a few seconds and try again." } };
  let name: string;
  try {
    name = assertValidStrategy(row.definition).meta.name;
  } catch {
    return { status: 409, body: { error: "That test's rules can no longer be read." } };
  }
  let outcome: Awaited<ReturnType<ShareDeps["runTest"]>>;
  try {
    outcome = await deps.runTest(user, row, AbortSignal.timeout(VERIFY_TIME_LIMIT_MS));
  } catch (error) {
    console.error("A test could not be run again to share it.", error);
    return { status: 503, body: { error: "The test could not be checked right now, so it can't be shared yet. Try again in a moment." } };
  }
  try {
    const share = await deps.create(user.id, {
      runId,
      strategyName: name,
      pairs: row.pairs,
      testDays: row.settings?.testDays ?? 60,
      snapshot: buildSnapshot(outcome.report, outcome.results, deps.now().toISOString()),
    });
    return { status: 200, body: { share: { id: share.id, path: `/r/${share.token}` } } };
  } catch (error) {
    if (error instanceof ShareLimitError) return { status: 429, body: { error: error.message } };
    throw error;
  }
}

export async function listSharesFlow(user: AuthUser, deps: ShareDeps = realDeps): Promise<FlowResult> {
  const shares = await deps.list(user.id);
  return { status: 200, body: { shares: shares.map((share) => ({ id: share.id, path: `/r/${share.token}`, strategyName: share.strategyName, pairs: share.pairs, createdAt: share.createdAt, views: share.views })) } };
}

export async function revokeShareFlow(user: AuthUser, id: string, deps: ShareDeps = realDeps): Promise<FlowResult> {
  if (!UUID.test(id)) return { status: 400, body: { error: "Not a valid report." } };
  return (await deps.revoke(user.id, id))
    ? { status: 200, body: { ok: true } }
    : { status: 404, body: { error: "That shared report was not found." } };
}
