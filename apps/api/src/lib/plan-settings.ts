// Plan limits the owner changed in the admin console (Settings), kept in
// platform_settings under "plan_limits". getEntitlements() is synchronous and
// used everywhere, so the edited table lives in a small in-process cache that
// every signed-in request refreshes at most once a minute. If the database
// cannot be read, the last known table (or the built-in defaults) is used.

import type { PoolClient } from "pg";
import { applyLimitOverrides, PLAN_LIMITS, validateLimitOverrides, type LimitOverrides } from "@trademind/shared/tester/entitlements";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

const KEY = "plan_limits";
const TTL_MS = 60_000;

let table: ReturnType<typeof applyLimitOverrides> = PLAN_LIMITS;
let loadedAt = 0;
let loading: Promise<void> | null = null;

/** The plan table in force: built-in defaults with the owner's edits applied. */
export function currentPlanLimits() {
  return table;
}

/** Refreshes the cache if it is older than a minute. Never throws. */
export async function ensurePlanSettings(db?: Db, nowMs = Date.now()) {
  if (nowMs - loadedAt < TTL_MS) return;
  loading ??= (async () => {
    try {
      // Inside the try: getPool() itself throws when no database is configured.
      const result = await (db ?? getPool()).query<{ value: LimitOverrides }>("SELECT value FROM platform_settings WHERE key = $1", [KEY]);
      table = applyLimitOverrides(result.rows[0]?.value ?? {});
      loadedAt = nowMs;
    } catch {
      // Keep what we had; try again on a later request.
      loadedAt = nowMs - TTL_MS + 10_000;
    } finally {
      loading = null;
    }
  })();
  await loading;
}

/** For tests: forget the cache. */
export function resetPlanSettingsCache() {
  table = PLAN_LIMITS;
  loadedAt = 0;
  loading = null;
}

/** The owner's edits, and when and by whom they were last saved. */
export async function getPlanSettings(db: Db = getPool()) {
  const result = await db
    .query<{ value: LimitOverrides; updated_at: Date; email: string | null }>(
      "SELECT s.value, s.updated_at, u.email FROM platform_settings AS s LEFT JOIN auth_users AS u ON u.id = s.updated_by WHERE s.key = $1",
      [KEY],
    )
    .catch(() => ({ rows: [] as Array<{ value: LimitOverrides; updated_at: Date; email: string | null }> }));
  const row = result.rows[0];
  return {
    defaults: PLAN_LIMITS,
    overrides: row?.value ?? {},
    inForce: applyLimitOverrides(row?.value ?? {}),
    updatedAt: row?.updated_at.toISOString() ?? null,
    updatedBy: row?.email ?? null,
  };
}

export class PlanSettingsError extends Error {}

/** Saves the owner's edits (replacing earlier ones). Returns before and after for the audit log. */
export async function savePlanSettings(input: unknown, by: string, db: Db = getPool()) {
  const checked = validateLimitOverrides(input);
  if (!checked.ok) throw new PlanSettingsError(checked.error);
  // Keep only values that differ from the defaults, so a later change to a
  // default in code still reaches plans the owner did not touch.
  const value: LimitOverrides = {};
  for (const [plan, edits] of Object.entries(checked.value) as Array<[keyof LimitOverrides, Record<string, number | null>]>) {
    const kept = Object.fromEntries(Object.entries(edits).filter(([key, limit]) => (PLAN_LIMITS[plan] as Record<string, unknown>)[key] !== limit));
    if (Object.keys(kept).length) value[plan] = kept;
  }
  const before = await getPlanSettings(db);
  await db.query(
    `INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [KEY, JSON.stringify(value), by],
  );
  table = applyLimitOverrides(value);
  loadedAt = Date.now();
  return { before: before.overrides, after: value };
}
