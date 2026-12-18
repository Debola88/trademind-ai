import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import {
  assertValidStrategy,
  canonicalizeStrategy,
} from "@trademind/shared/strategy-dsl/schema";
import {
  getInstrument,
  isInstrumentSymbol,
  usdConversionSymbol,
} from "@trademind/shared/instruments/registry";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

/** A refusal the API can show to the user as-is. */
export class TesterError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TesterError";
  }
}

/** Validates a definition, turning failures into a 400 the API can show. */
function parseDefinition(input: unknown) {
  try {
    return assertValidStrategy(input, { crossMarket: true });
  } catch (error) {
    throw new TesterError(error instanceof Error ? error.message : "Invalid strategy definition.", 400);
  }
}

export const MAX_REPORT_BYTES = 300_000;
/** A registered run may download candles for this long, and holds a test credit while it runs. */
export const RUN_WINDOW_MS = 2 * 60 * 60 * 1000;

// ---- Saved strategies ----

export type SavedStrategy = {
  id: string;
  name: string;
  definition: unknown;
  /** Set (with the reason) when its rules are a Pro-only preset and the viewer has no Pro: definition is then null. */
  locked?: string;
  /** Locked by the plan (a trial ended, say) rather than because it is a Pro-only preset. */
  planLocked?: boolean;
  createdAt: string;
  updatedAt: string;
};

type StrategyRow = {
  id: string;
  name: string;
  definition: unknown;
  created_at: Date;
  updated_at: Date;
};

const toStrategy = (row: StrategyRow): SavedStrategy => ({
  id: row.id,
  name: row.name,
  definition: row.definition,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export async function listStrategies(userId: string, db: Db = getPool()) {
  const result = await db.query<StrategyRow>(
    `SELECT id, name, definition, created_at, updated_at
     FROM tester_strategies WHERE user_id = $1
     ORDER BY updated_at DESC LIMIT 200`,
    [userId],
  );
  return result.rows.map(toStrategy);
}

/**
 * Saved strategies beyond what the plan keeps open (the most recently edited
 * ones stay open), for accounts that fell back to a smaller plan, such as when
 * a trial ends. They are locked, not deleted: nothing is stored differently,
 * so subscribing opens them again at once. `allowance` null means no limit.
 */
export async function lockedStrategyIds(userId: string, allowance: number | null, db: Db = getPool()): Promise<Set<string>> {
  if (allowance === null) return new Set();
  const result = await db.query<{ id: string }>(
    "SELECT id FROM tester_strategies WHERE user_id = $1 ORDER BY updated_at DESC, id OFFSET $2",
    [userId, allowance],
  );
  return new Set(result.rows.map((row) => row.id));
}

/** What a locked saved strategy tells its owner. */
export const planLockMessage = (allowance: number) =>
  `This saved strategy is locked because your plan keeps ${allowance} open. Subscribe to Pro to open it again. You can still delete or export it.`;

/** Throws when the saved strategy is locked by the plan (used before running, resuming or publishing it). */
export async function assertStrategyOpen(userId: string, strategyId: string, allowance: number | null | undefined, db: Db = getPool()) {
  if (allowance === null || allowance === undefined) return;
  if ((await lockedStrategyIds(userId, allowance, db)).has(strategyId)) throw new TesterError(planLockMessage(allowance), 403);
}

export async function getStrategy(userId: string, id: string, db: Db = getPool()) {
  const result = await db.query<StrategyRow>(
    `SELECT id, name, definition, created_at, updated_at
     FROM tester_strategies WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return result.rows[0] ? toStrategy(result.rows[0]) : null;
}

/** Saves a new strategy; `limit` is the plan's cap (null for unlimited). */
export async function createStrategy(
  userId: string,
  input: unknown,
  limit: number | null,
  db: Db = getPool(),
) {
  const definition = parseDefinition(input);
  // The limit check and the insert are one statement, so two simultaneous
  // saves cannot both slip under the cap.
  const result = await db.query<StrategyRow>(
    `INSERT INTO tester_strategies (user_id, name, definition)
     SELECT $1, $2, $3::jsonb
     WHERE $4::int IS NULL
        OR (SELECT COUNT(*) FROM tester_strategies WHERE user_id = $1) < $4::int
     RETURNING id, name, definition, created_at, updated_at`,
    [userId, definition.meta.name, JSON.stringify(definition), limit],
  );
  if (!result.rows[0]) {
    throw new TesterError(
      `Your plan allows ${limit} saved ${limit === 1 ? "strategy" : "strategies"}. Delete one to save another.`,
      403,
    );
  }
  return toStrategy(result.rows[0]);
}

export async function updateStrategy(
  userId: string,
  id: string,
  input: unknown,
  db: Db = getPool(),
) {
  const definition = parseDefinition(input);
  const result = await db.query<StrategyRow>(
    `UPDATE tester_strategies
     SET name = $3, definition = $4::jsonb, updated_at = now()
     WHERE id = $1 AND user_id = $2
     RETURNING id, name, definition, created_at, updated_at`,
    [id, userId, definition.meta.name, JSON.stringify(definition)],
  );
  return result.rows[0] ? toStrategy(result.rows[0]) : null;
}

export async function deleteStrategy(userId: string, id: string, db: Db = getPool()) {
  const result = await db.query(
    "DELETE FROM tester_strategies WHERE id = $1 AND user_id = $2",
    [id, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

// ---- Test runs ----

/**
 * check: a hidden run that never counts as a test result. "costs" is the
 * "Is it overfit?" re-run (costs raised); "grid" is the parameter stability
 * map. Both are closed as failed and left out of the user's test history.
 */
export type RunSettings = { testDays: number; check?: "costs" | "grid" };

/** Hidden check runs (overfit check, stability map) one user may start per hour. */
export const CHECK_RUNS_PER_HOUR = 20;

export type StartedRun = { runId: string; used: number; limit: number | null };

const MONTH_START_SQL = "date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'";

// Failed runs, runs abandoned for over two hours and hidden check runs (which
// are free) do not use a credit.
const COUNTED_RUNS_SQL = `user_id = $1
  AND created_at >= ${MONTH_START_SQL}
  AND COALESCE(settings->>'check', '') = ''
  AND (status = 'completed'
       OR (status = 'started' AND created_at > now() - interval '2 hours'))`;

export function hashDefinition(definition: unknown) {
  return createHash("sha256").update(canonicalizeStrategy(definition)).digest("hex");
}

/**
 * The id of the stored, never-edited version of these exact rules, creating it
 * the first time. Identical rules (in any key order) share one version.
 */
export async function upsertVersion(db: Db, userId: string, strategyId: string | null, definition: unknown) {
  const version = await db.query<{ id: string }>(
    `INSERT INTO tester_strategy_versions (user_id, strategy_id, definition, definition_hash)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (user_id, definition_hash)
     DO UPDATE SET strategy_id = COALESCE(EXCLUDED.strategy_id, tester_strategy_versions.strategy_id)
     RETURNING id`,
    [userId, strategyId, JSON.stringify(definition), hashDefinition(definition)],
  );
  return version.rows[0].id;
}

export async function monthlyRunCount(userId: string, db: Db = getPool()) {
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM tester_runs WHERE ${COUNTED_RUNS_SQL}`,
    [userId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Registers a test before any data is served: validates the rules, records the
 * exact version tested, checks the monthly limit and creates the run. Pass a
 * client to run inside a caller-managed connection (used by tests).
 */
export async function startRun(
  input: {
    userId: string;
    definition: unknown;
    pairs: string[];
    settings: RunSettings;
    testsPerMonth: number | null;
    strategyId?: string | null;
  },
  client?: Db,
): Promise<StartedRun> {
  const definition = parseDefinition(input.definition);
  const pairs = input.pairs;
  if (
    pairs.length === 0 ||
    new Set(pairs).size !== pairs.length ||
    pairs.length > 4 ||
    pairs.some((pair) => !isInstrumentSymbol(pair))
  ) {
    throw new TesterError("Choose between one and four supported markets, each only once.", 400);
  }
  const { testDays } = input.settings;
  if (!Number.isInteger(testDays) || testDays < 7 || testDays > 365) {
    throw new TesterError("Test windows must be a whole number of days from 7 to 365.", 400);
  }

  const owned = client ?? (await getPool().connect());
  try {
    await owned.query("BEGIN");
    // Serialise this user's registrations so two tabs cannot both take the last credit.
    await owned.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`tester-run:${input.userId}`]);
    const counted = await owned.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM tester_runs WHERE ${COUNTED_RUNS_SQL}`,
      [input.userId],
    );
    const used = Number(counted.rows[0]?.count ?? 0);
    if (input.settings.check) {
      // Check runs are free, so they are capped by the hour instead: each one downloads candles.
      const recent = await owned.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM tester_runs
          WHERE user_id = $1 AND settings->>'check' IS NOT NULL AND created_at > now() - interval '1 hour'`,
        [input.userId],
      );
      if (Number(recent.rows[0]?.count ?? 0) >= CHECK_RUNS_PER_HOUR) {
        await owned.query("ROLLBACK");
        throw new TesterError(`You have run ${CHECK_RUNS_PER_HOUR} checks in the last hour. Wait a little and try again.`, 429);
      }
    } else if (input.testsPerMonth !== null && used >= input.testsPerMonth) {
      await owned.query("ROLLBACK");
      throw new TesterError(
        `You have used all ${input.testsPerMonth} tests for this month. They reset on the 1st (UTC).`,
        403,
      );
    }

    if (input.strategyId) {
      const strategy = await owned.query("SELECT 1 FROM tester_strategies WHERE id = $1 AND user_id = $2", [
        input.strategyId,
        input.userId,
      ]);
      if ((strategy.rowCount ?? 0) === 0) {
        await owned.query("ROLLBACK");
        throw new TesterError("That saved strategy was not found.", 404);
      }
    }
    const versionId = await upsertVersion(owned, input.userId, input.strategyId ?? null, definition);
    const run = await owned.query<{ id: string }>(
      `INSERT INTO tester_runs (user_id, version_id, pairs, settings)
       VALUES ($1, $2, $3, $4::jsonb) RETURNING id`,
      [input.userId, versionId, pairs, JSON.stringify(input.settings)],
    );
    await owned.query("COMMIT");
    return { runId: run.rows[0].id, used: input.settings.check ? used : used + 1, limit: input.testsPerMonth };
  } catch (error) {
    if (!(error instanceof TesterError)) {
      try {
        await owned.query("ROLLBACK");
      } catch {
        // The connection is already unusable; the original error matters more.
      }
    }
    throw error;
  } finally {
    if (!client) (owned as PoolClient).release();
  }
}

export type RunForDownload = {
  status: string;
  pairs: string[];
  entryTimeframe: string;
  /** Other markets the strategy's rules read as signals (US10Y, gold, ...). */
  signalMarkets: string[];

  createdAt: Date;
};

export async function getRunForDownload(userId: string, runId: string, db: Db = getPool()) {
  const result = await db.query<{
    status: string;
    pairs: string[];
    entry_timeframe: string;
    signal_markets: string[] | null;
    created_at: Date;
  }>(
    `SELECT r.status, r.pairs, v.definition->>'entryTimeframe' AS entry_timeframe, r.created_at,
            ARRAY(SELECT DISTINCT s.value->>'market' FROM jsonb_each(v.definition->'series') AS s
                   WHERE s.value->>'market' IS NOT NULL) AS signal_markets
     FROM tester_runs r JOIN tester_strategy_versions v ON v.id = r.version_id
     WHERE r.id = $1 AND r.user_id = $2`,
    [runId, userId],
  );
  const row = result.rows[0];
  return row
    ? ({
        status: row.status,
        pairs: row.pairs,
        entryTimeframe: row.entry_timeframe,
        signalMarkets: row.signal_markets ?? [],
        createdAt: row.created_at,
      } satisfies RunForDownload)
    : null;
}

/** Whether a registered run may download this pair and timeframe right now. */
/** Daily closes of the FX pair a tested market needs to convert its P&L into dollars. */
export function isConversionDownload(run: Pick<RunForDownload, "pairs">, request: { symbol: string; timeframe: string }) {
  if (request.timeframe !== "D1" || run.pairs.includes(request.symbol)) return false;
  return run.pairs.some((pair) => {
    const instrument = getInstrument(pair);
    return instrument !== null && usdConversionSymbol(instrument) === request.symbol;
  });
}

/** Candles of another market the strategy reads as a signal (not one of the tested pairs). */
export function isSignalDownload(run: Pick<RunForDownload, "pairs" | "signalMarkets">, request: { symbol: string }) {
  return !run.pairs.includes(request.symbol) && (run.signalMarkets ?? []).includes(request.symbol);
}

export function authorizeRunDownload(
  run: RunForDownload | null,
  request: { symbol: string; timeframe: string },
  nowMs = Date.now(),
): { ok: true } | { ok: false; status: number; message: string } {
  if (!run) return { ok: false, status: 403, message: "Start a test first; candles are only served to a registered test." };
  if (run.status !== "started" || nowMs - run.createdAt.getTime() > RUN_WINDOW_MS) {
    return { ok: false, status: 403, message: "This test is no longer active. Start a new test." };
  }
  if (!run.pairs.includes(request.symbol) && !isConversionDownload(run, request) && !isSignalDownload(run, request)) {
    return { ok: false, status: 403, message: `${request.symbol} is not part of this test.` };
  }
  if (request.timeframe !== "D1" && request.timeframe !== run.entryTimeframe) {
    return { ok: false, status: 403, message: `${request.timeframe} candles are not part of this test.` };
  }
  return { ok: true };
}

/** The shape a stored report must have. Reports come from the browser, so check it. */
export function assertReportShape(report: unknown) {
  const item = report as Record<string, unknown> | null;
  const gate = item?.gate as Record<string, unknown> | undefined;
  const pooled = item?.pooled as Record<string, unknown> | undefined;
  if (
    !item ||
    typeof item !== "object" ||
    typeof item.tradeCount !== "number" ||
    !Number.isFinite(item.tradeCount) ||
    !pooled ||
    typeof pooled !== "object" ||
    !gate ||
    typeof gate.passed !== "boolean" ||
    !Array.isArray(gate.checks)
  ) {
    throw new TesterError("The report is not in the expected format.", 400);
  }
  if (JSON.stringify(report).length > MAX_REPORT_BYTES) {
    throw new TesterError("The report is too large to store.", 413);
  }
}

export async function completeRun(userId: string, runId: string, report: unknown, db: Db = getPool()) {
  assertReportShape(report);
  const result = await db.query(
    `UPDATE tester_runs
     -- serverCheck is written only by the server (see verified-test.ts); a browser cannot plant one.
     SET status = 'completed', report = $3::jsonb - 'serverCheck', completed_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'started'
     RETURNING id`,
    [runId, userId, JSON.stringify(report)],
  );
  if ((result.rowCount ?? 0) === 0) {
    throw new TesterError("This test is not active, so a report cannot be saved for it.", 409);
  }
}

export async function failRun(userId: string, runId: string, message: string, db: Db = getPool()) {
  await db.query(
    `UPDATE tester_runs SET status = 'failed', error = left($3, 500), completed_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'started'`,
    [runId, userId, message],
  );
}

/** One finished test of a strategy, with its trades. */
export type TestedRun = {
  runId: string;
  pairs: string[];
  testedAt: string;
  tradeCount: number;
  avgR: number | null;
  gatePassed: boolean | null;
  /** The packed closed trades (see prop/simulate.mjs), or null when the test was too large to keep them. */
  tradeLog: unknown;
};

export type TestedStrategy = TestedRun & {
  strategyId: string;
  name: string;
  entryTimeframe: string | null;
  /** The tests are of the strategy's current rules (not an older version). */
  current: boolean;
  /**
   * The latest test, plus earlier tests of the same rules on other markets: a
   * test covers at most four markets, so a strategy on six is tested twice.
   * Together they are the strategy as it would trade live.
   */
  runs: TestedRun[];
};

/**
 * Each of the user's saved strategies with its most recent finished test
 * (not a hidden check run) and, for the same rules, the latest test of each
 * other set of markets that does not overlap it, with their trade logs, for
 * Portfolio Lab. Strategies never tested are left out.
 */
export async function latestTestedStrategies(userId: string, db: Db = getPool()): Promise<TestedStrategy[]> {
  const result = await db.query<{
    strategy_id: string; name: string; definition: unknown; run_id: string; pairs: string[]; completed_at: Date;
    trade_count: string | null; avg_r: string | null; gate_passed: boolean | null; trade_log: unknown; version_hash: string;
  }>(
    // The latest test of each version and set of markets; the newest version per strategy is chosen below.
    `SELECT DISTINCT ON (s.id, v.id, r.pairs)
            s.id AS strategy_id, s.name, s.definition, r.id AS run_id, r.pairs, r.completed_at,
            r.report->>'tradeCount' AS trade_count, r.report->'pooled'->>'avgR' AS avg_r,
            (r.report->'gate'->>'passed')::boolean AS gate_passed, r.report->'tradeLog' AS trade_log,
            v.definition_hash AS version_hash
       FROM tester_strategies AS s
       JOIN tester_strategy_versions AS v ON v.strategy_id = s.id
       JOIN tester_runs AS r ON r.version_id = v.id
      WHERE s.user_id = $1 AND r.status = 'completed' AND COALESCE(r.settings->>'check', '') = ''
      ORDER BY s.id, v.id, r.pairs, r.completed_at DESC`,
    [userId],
  );
  const byStrategy = new Map<string, typeof result.rows>();
  for (const row of result.rows) {
    if (!byStrategy.has(row.strategy_id)) byStrategy.set(row.strategy_id, []);
    byStrategy.get(row.strategy_id)!.push(row);
  }
  const toRun = (row: (typeof result.rows)[number]): TestedRun => ({
    runId: row.run_id,
    pairs: row.pairs,
    testedAt: row.completed_at.toISOString(),
    tradeCount: Number(row.trade_count ?? 0),
    avgR: row.avg_r === null ? null : Number(row.avg_r),
    gatePassed: row.gate_passed,
    tradeLog: row.trade_log && typeof row.trade_log === "object" ? row.trade_log : null,
  });
  return [...byStrategy.values()]
    .map((rows) => {
      rows.sort((a, b) => b.completed_at.getTime() - a.completed_at.getTime());
      const latest = rows[0];
      // Same rules as the latest test, markets not already covered, newest first.
      const covered = new Set(latest.pairs);
      const runs = [latest];
      for (const row of rows.slice(1)) {
        if (row.version_hash !== latest.version_hash || row.pairs.some((pair) => covered.has(pair))) continue;
        row.pairs.forEach((pair) => covered.add(pair));
        runs.push(row);
      }
      let current = false;
      try {
        current = hashDefinition(assertValidStrategy(latest.definition, { crossMarket: true })) === latest.version_hash;
      } catch {
        current = false;
      }
      const definition = latest.definition as { entryTimeframe?: string } | null;
      return {
        ...toRun(latest),
        strategyId: latest.strategy_id,
        name: latest.name,
        entryTimeframe: typeof definition?.entryTimeframe === "string" ? definition.entryTimeframe : null,
        current,
        runs: runs.map(toRun),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type RunSummary = {
  id: string;
  status: string;
  strategyName: string;
  entryTimeframe: string;
  pairs: string[];
  testDays: number | null;
  createdAt: string;
  tradeCount: number | null;
  avgR: number | null;
  gatePassed: boolean | null;
};

/**
 * How many different versions of a strategy finished a test: the saved
 * strategy's versions, or (for rules tested without saving) versions with the
 * same name. At least 1. Used to raise the bar in the overfit check.
 */
export async function versionsTried(userId: string, input: { strategyId: string | null; name: string | null }, db: Db = getPool()) {
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(DISTINCT r.version_id)::text AS count
       FROM tester_runs r JOIN tester_strategy_versions v ON v.id = r.version_id
      WHERE r.user_id = $1 AND r.status = 'completed'
        -- A saved strategy counts its own versions only; rules tested unsaved fall back to the name.
        AND CASE WHEN $2::uuid IS NOT NULL THEN v.strategy_id = $2::uuid
                 ELSE $3::text IS NOT NULL AND v.definition->'meta'->>'name' = $3::text END`,
    [userId, input.strategyId, input.name],
  );
  return Math.max(1, Number(result.rows[0]?.count ?? 0));
}

export async function listRuns(userId: string, limit = 50, db: Db = getPool()): Promise<RunSummary[]> {
  const result = await db.query<{
    id: string;
    status: string;
    name: string;
    entry_timeframe: string;
    pairs: string[];
    test_days: string | null;
    created_at: Date;
    trade_count: string | null;
    avg_r: string | null;
    gate_passed: boolean | null;
  }>(
    `SELECT r.id, r.status, v.definition->'meta'->>'name' AS name,
            v.definition->>'entryTimeframe' AS entry_timeframe, r.pairs,
            r.settings->>'testDays' AS test_days, r.created_at,
            r.report->>'tradeCount' AS trade_count,
            r.report->'pooled'->>'avgR' AS avg_r,
            (r.report->'gate'->>'passed')::boolean AS gate_passed
     FROM tester_runs r JOIN tester_strategy_versions v ON v.id = r.version_id
     WHERE r.user_id = $1 AND r.settings->>'check' IS NULL
     ORDER BY r.created_at DESC LIMIT $2`,
    [userId, Math.min(Math.max(limit, 1), 100)],
  );
  return result.rows.map((row) => ({
    id: row.id,
    status: row.status,
    strategyName: row.name,
    entryTimeframe: row.entry_timeframe,
    pairs: row.pairs,
    testDays: row.test_days === null ? null : Number(row.test_days),
    createdAt: row.created_at.toISOString(),
    tradeCount: row.trade_count === null ? null : Number(row.trade_count),
    avgR: row.avg_r === null ? null : Number(row.avg_r),
    gatePassed: row.gate_passed,
  }));
}

export async function getRun(userId: string, runId: string, db: Db = getPool()) {
  const result = await db.query<{
    id: string;
    status: string;
    pairs: string[];
    settings: unknown;
    report: unknown;
    error: string | null;
    created_at: Date;
    definition: unknown;
    strategy_id: string | null;
  }>(
    `SELECT r.id, r.status, r.pairs, r.settings, r.report, r.error, r.created_at, v.definition, v.strategy_id
     FROM tester_runs r JOIN tester_strategy_versions v ON v.id = r.version_id
     WHERE r.id = $1 AND r.user_id = $2`,
    [runId, userId],
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        status: row.status,
        pairs: row.pairs,
        settings: row.settings,
        report: row.report,
        error: row.error,
        createdAt: row.created_at.toISOString(),
        definition: row.definition,
        strategyId: row.strategy_id,
      }
    : null;
}

export type LatestTest = {
  runId: string;
  versionHash: string;
  createdAt: string;
  tradeCount: number | null;
  avgR: number | null;
  profitFactor: number | null;
  gatePassed: boolean | null;
  /** How each market in the test did: the pass above is for these markets together, not for any other. */
  byMarket: Array<{ market: string; avgR: number | null; trades: number }>;
};

/**
 * The newest completed test of each saved strategy, with the hash of the rules
 * it tested so the caller can tell whether the current rules were tested.
 */
export async function latestTestsByStrategy(userId: string, db: Db = getPool()): Promise<Record<string, LatestTest>> {
  const result = await db.query<{
    strategy_id: string;
    id: string;
    definition_hash: string;
    created_at: Date;
    trade_count: string | null;
    avg_r: string | null;
    profit_factor: string | null;
    gate_passed: boolean | null;
    by_pair: Array<{ key?: string; summary?: { trades?: number; avgR?: number | null } }> | null;
  }>(
    `SELECT DISTINCT ON (v.strategy_id)
            v.strategy_id, r.id, v.definition_hash, r.created_at,
            r.report->>'tradeCount' AS trade_count,
            r.report->'pooled'->>'avgR' AS avg_r,
            r.report->'pooled'->>'profitFactor' AS profit_factor,
            (r.report->'gate'->>'passed')::boolean AS gate_passed,
            r.report->'byPair' AS by_pair
       FROM tester_runs r JOIN tester_strategy_versions v ON v.id = r.version_id
      -- Robustness checks and the like are not the strategy's test.
      WHERE r.user_id = $1 AND r.status = 'completed' AND v.strategy_id IS NOT NULL AND r.settings->>'check' IS NULL AND r.report ? 'pooled'
      ORDER BY v.strategy_id, r.created_at DESC`,
    [userId],
  );
  const number = (value: string | null) => (value === null || value === "" ? null : Number(value));
  return Object.fromEntries(
    result.rows.map((row) => [
      row.strategy_id,
      {
        runId: row.id,
        versionHash: row.definition_hash,
        createdAt: row.created_at.toISOString(),
        tradeCount: number(row.trade_count),
        avgR: number(row.avg_r),
        profitFactor: number(row.profit_factor),
        gatePassed: row.gate_passed,
        byMarket: (Array.isArray(row.by_pair) ? row.by_pair : []).flatMap((pair) =>
          typeof pair?.key === "string" ? [{ market: pair.key, avgR: typeof pair.summary?.avgR === "number" ? pair.summary.avgR : null, trades: Number(pair.summary?.trades ?? 0) }] : [],
        ),
      },
    ]),
  );
}
