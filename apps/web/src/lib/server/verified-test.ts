import type { PoolClient } from "pg";
import { livePlanSql, type AuthUser } from "@trademind/api/lib/auth";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { readCandlesForTester, getPool, type MarketSymbol, type MarketTimeframe } from "@trademind/api/lib/market-data-store";
import { hashDefinition } from "@trademind/api/lib/tester-store";
import { decodeCandles, encodeCandles } from "@trademind/shared/tester/candle-codec";
import { authorizeCandleRequest } from "@trademind/shared/tester/entitlements";
import { assertValidStrategy } from "@trademind/shared/strategy-dsl/schema";
import { runStrategyTest, type CandleLoader, type TestTimeframe } from "../tester/run-test";

/**
 * Results shown with a shared strategy. Tests run in the trader's browser and
 * their reports are stored as sent, so a shared result could be made up. Before
 * a strategy is shared, the server runs the author's latest test of those exact
 * rules again (same markets, same window, the author's plan's history) and
 * only its own numbers are shown. The result is kept on the run, so sharing
 * the same test again is instant.
 */
export type VerifiedTest = {
  tradeCount: number | null;
  /** Closed trades in the pooled results (the admin console's "test trades"). Missing on checks made before 2026-12-13. */
  trades?: number | null;
  winRatePct?: number | null;
  avgR: number | null;
  /** The 95% range of the average R. */
  ciLowR?: number | null;
  ciHighR?: number | null;
  /** How much the R of a trade varies (the drift pause needs it). Missing on checks made before it was added. */
  stdR?: number | null;
  profitFactor: number | null;
  gatePassed: boolean | null;
  /** When the server ran the test. */
  testedAt: string;
  verified: true;
};

/** Longest the server spends re-running a test while a message is being posted. */
export const VERIFY_TIME_LIMIT_MS = 40_000;

const STORED: Record<TestTimeframe, MarketTimeframe> = { M15: "15min", H1: "1h", H4: "4h", D1: "1day" };

type Row = { run_id: string; pairs: string[]; settings: { testDays?: number }; definition: unknown; server_check: VerifiedTest | null };

const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The headline numbers of a report the server produced. */
export function summarize(report: unknown, testedAt: string): VerifiedTest {
  const value = (report ?? {}) as {
    tradeCount?: unknown;
    pooled?: { trades?: unknown; winRatePct?: unknown; avgR?: unknown; ciLowR?: unknown; ciHighR?: unknown; stdR?: unknown; profitFactor?: unknown };
    gate?: { passed?: unknown };
  };
  return {
    tradeCount: number(value.tradeCount),
    trades: number(value.pooled?.trades),
    winRatePct: number(value.pooled?.winRatePct),
    avgR: number(value.pooled?.avgR),
    ciLowR: number(value.pooled?.ciLowR),
    ciHighR: number(value.pooled?.ciHighR),
    stdR: number(value.pooled?.stdR),
    profitFactor: number(value.pooled?.profitFactor),
    gatePassed: typeof value.gate?.passed === "boolean" ? value.gate.passed : null,
    testedAt,
    verified: true,
  };
}

export type VerifyDeps = {
  /** The latest finished test of the strategy's current rules, or null. */
  latestRun: (userId: string, strategyId: string) => Promise<Row | null>;
  runTest: (user: Pick<AuthUser, "plan" | "role" | "permissions">, row: Row, signal: AbortSignal) => Promise<unknown>;
  save: (userId: string, runId: string, check: VerifiedTest) => Promise<void>;
  now: () => Date;
};

async function latestRun(userId: string, strategyId: string): Promise<Row | null> {
  const db = getPool();
  const strategy = await db.query<{ definition: unknown }>("SELECT definition FROM tester_strategies WHERE id = $1 AND user_id = $2", [strategyId, userId]);
  if (!strategy.rows[0]) return null;
  let hash: string;
  try {
    hash = hashDefinition(assertValidStrategy(strategy.rows[0].definition));
  } catch {
    return null;
  }
  const result = await db.query<Row>(
    `SELECT r.id AS run_id, r.pairs, r.settings, v.definition, r.report->'serverCheck' AS server_check
       FROM tester_runs AS r JOIN tester_strategy_versions AS v ON v.id = r.version_id
      WHERE r.user_id = $1 AND v.strategy_id = $2 AND v.definition_hash = $3
        AND r.status = 'completed' AND COALESCE(r.settings->>'check', '') = ''
      ORDER BY r.completed_at DESC LIMIT 1`,
    [userId, strategyId, hash],
  );
  return result.rows[0] ?? null;
}

/** The same test on the server, with the candles the author's plan allows: its report and its trades. */
export async function runServerTestFull(user: Pick<AuthUser, "plan" | "role" | "permissions">, row: Row, signal: AbortSignal) {
  const { limits } = getEntitlements(user);
  const loadCandles: CandleLoader = async (symbol, timeframe) => {
    const decision = authorizeCandleRequest(limits, { symbol, timeframe, purpose: row.pairs.includes(symbol) ? "market" : "conversion" });
    if (!decision.ok) throw new Error(decision.message);
    const candles = await readCandlesForTester({ symbol: symbol as MarketSymbol, timeframe: STORED[timeframe], sinceMs: decision.sinceMs });
    // Through the same encoding the browser receives, so prices are rounded identically.
    return decodeCandles(encodeCandles(candles));
  };
  return runStrategyTest({ request: { definition: row.definition, pairs: row.pairs, testDays: row.settings?.testDays ?? 60 }, loadCandles, signal });
}

/** The same test on the server, with the candles the author's plan allows. Returns the report only. */
export async function runServerTest(user: Pick<AuthUser, "plan" | "role" | "permissions">, row: Row, signal: AbortSignal) {
  return (await runServerTestFull(user, row, signal)).report;
}

type Db = Pick<PoolClient, "query">;

async function save(userId: string, runId: string, check: VerifiedTest, db: Db = getPool()) {
  await db.query(
    "UPDATE tester_runs SET report = report || jsonb_build_object('serverCheck', $3::jsonb) WHERE id = $1 AND user_id = $2",
    [runId, userId, JSON.stringify(check)],
  );
}

const realDeps: VerifyDeps = { latestRun, runTest: runServerTest, save, now: () => new Date() };

/**
 * The server's own results for a strategy about to be shared:
 * - `{ test }` with verified numbers,
 * - `{ test: null, reason: "untested" }` when its current rules have no finished test,
 * - `{ test: null, reason: "unchecked" }` when the test could not be run again in time.
 */
export async function verifiedTestFor(
  user: AuthUser,
  strategyId: string,
  deps: VerifyDeps = realDeps,
): Promise<{ test: VerifiedTest; reason?: never } | { test: null; reason: "untested" | "unchecked" }> {
  const row = await deps.latestRun(user.id, strategyId);
  if (!row) return { test: null, reason: "untested" };
  return checkRow(user, user.id, row, deps);
}

/** Runs one stored test again on the server, unless it already was, and keeps the result. */
async function checkRow(
  author: Pick<AuthUser, "plan" | "role" | "permissions">,
  authorId: string,
  row: Row,
  deps: Pick<VerifyDeps, "runTest" | "save" | "now">,
  timeLimitMs = VERIFY_TIME_LIMIT_MS,
): Promise<{ test: VerifiedTest; reason?: never } | { test: null; reason: "unchecked" }> {
  // A check saved before the spread (stdR) was recorded is run once more, so the drift pause can use it.
  if (row.server_check && row.server_check.verified === true && row.server_check.stdR !== undefined) return { test: row.server_check };
  if (!(timeLimitMs > 0)) return { test: null, reason: "unchecked" };
  try {
    const report = await deps.runTest(author, row, AbortSignal.timeout(Math.min(timeLimitMs, VERIFY_TIME_LIMIT_MS)));
    const check = summarize(report, deps.now().toISOString());
    await deps.save(authorId, row.run_id, check);
    return { test: check };
  } catch (error) {
    console.error("A test could not be run again on the server.", error);
    return { test: null, reason: "unchecked" };
  }
}

type AuthorRow = Row & { user_id: string; role: AuthUser["role"]; plan: AuthUser["plan"]; permissions: string[] };

/**
 * A finished test by id, with its author's plan as it is now (whose history
 * limits apply): a running trial, free Pro given by staff or a paid
 * subscription counts as Pro, exactly as when the author signs in.
 */
async function runWithAuthor(runId: string, db: Db = getPool()): Promise<AuthorRow | null> {
  const result = await db.query<AuthorRow>(
    `SELECT r.id AS run_id, r.user_id, r.pairs, r.settings, v.definition, r.report->'serverCheck' AS server_check,
            users.role, ${livePlanSql(billingEnabled())} AS plan,
            CASE WHEN users.role = 'staff'
                 THEN COALESCE((SELECT array_agg(sp.permission) FROM staff_permissions AS sp WHERE sp.user_id = users.id), '{}')
                 ELSE '{}'::text[] END AS permissions
       FROM tester_runs AS r
       JOIN tester_strategy_versions AS v ON v.id = r.version_id
       JOIN auth_users AS users ON users.id = r.user_id
      WHERE r.id = $1 AND r.status = 'completed' AND COALESCE(r.settings->>'check', '') = ''`,
    [runId],
  );
  return result.rows[0] ?? null;
}

/**
 * verifyRun's database steps on a given connection: inside a background job,
 * the job's own connection (the pool's single one is held by the job, so a
 * second request for it would only wait and fail). Candles come from the
 * separate bulk pool either way.
 */
export function verifyDepsOn(db: Db) {
  return {
    find: (runId: string) => runWithAuthor(runId, db),
    runTest: runServerTest,
    save: (userId: string, runId: string, check: VerifiedTest) => save(userId, runId, check, db),
    now: () => new Date(),
  };
}

/**
 * For the admin console: runs any finished test again on the server (once)
 * so staff see verified numbers rather than what the author's browser sent.
 */
export async function verifyRun(
  runId: string,
  deps: { find: (runId: string) => Promise<AuthorRow | null> } & Pick<VerifyDeps, "runTest" | "save" | "now"> = { find: runWithAuthor, ...realDeps },
  { timeLimitMs = VERIFY_TIME_LIMIT_MS }: { timeLimitMs?: number } = {},
): Promise<{ test: VerifiedTest; reason?: never } | { test: null; reason: "missing" | "unchecked" }> {
  const row = await deps.find(runId);
  if (!row) return { test: null, reason: "missing" };
  // A plan other than pro/free (an old value) is treated as Free, as getEntitlements does.
  const plan = row.plan === "pro" ? "pro" : "free";
  return checkRow({ plan, role: row.role, permissions: row.permissions }, row.user_id, row, deps, timeLimitMs);
}
