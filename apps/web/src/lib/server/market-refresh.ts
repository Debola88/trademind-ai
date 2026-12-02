import { getPool } from "@trademind/api/lib/market-data-store";
import { refreshMarketData } from "@trademind/api/scripts/refresh-market-data";

// The scheduled market-data refresh, run by an outside scheduler (cron-job.org)
// calling /api/jobs/refresh-market-data every 15 minutes. GitHub's scheduler
// proved unreliable (runs hours apart), so this replaced it.
//
// Each call works out from the clock which timeframes are due and runs the
// same refresh as the script (store candles, check freshness, run strategies,
// reconcile orders, send email, and once an hour the forward test). Runs are
// recorded in job_runs; a call while the last one is still running is skipped.

const SCHEDULES = {
  quarterHour: "3,18,33,48 * * * *",
  hour: "7 * * * *",
  fourHours: "12 */4 * * *",
  day: "27 0 * * *",
} as const;

/** The refresh schedules due at this time, for a call every 15 minutes. */
export function dueSchedules(now: Date): string[] {
  const minute = now.getUTCMinutes();
  const hour = now.getUTCHours();
  const firstQuarter = minute < 15;
  return [
    SCHEDULES.quarterHour,
    ...(firstQuarter ? [SCHEDULES.hour] : []),
    ...(firstQuarter && hour % 4 === 0 ? [SCHEDULES.fourHours] : []),
    ...(firstQuarter && hour === 0 ? [SCHEDULES.day] : []),
  ];
}

export type RefreshDeps = {
  refresh: (options: { apiUrl: string; schedule: string; requestDelayMs: number; now: Date }) => Promise<void>;
  /** Starts a run unless one began in the last 10 minutes and has not finished; returns its id. */
  begin: (trigger: string) => Promise<string | null>;
  finish: (id: string, outcome: { status: "succeeded" | "failed"; summary: Record<string, unknown>; error?: string }) => Promise<void>;
};

const JOB = "refresh-market-data";

export const realRefreshDeps: RefreshDeps = {
  refresh: (options) => refreshMarketData(options),
  async begin(trigger) {
    // Short queries only: the pool's single connection must stay free for the
    // ingest requests the refresh makes.
    const running = await getPool().query(
      "SELECT 1 FROM job_runs WHERE job = $1 AND status = 'running' AND started_at > now() - interval '10 minutes' LIMIT 1",
      [JOB],
    );
    if ((running.rowCount ?? 0) > 0) return null;
    const run = await getPool().query<{ id: string }>("INSERT INTO job_runs (job, status, trigger) VALUES ($1, 'running', $2) RETURNING id::text", [JOB, trigger]);
    return run.rows[0].id;
  },
  async finish(id, outcome) {
    await getPool().query("UPDATE job_runs SET status = $2, summary = $3, error = $4, finished_at = now() WHERE id = $1::bigint", [
      id,
      outcome.status,
      outcome.summary,
      outcome.error?.slice(0, 2000) ?? null,
    ]);
  },
};

/**
 * Runs every due schedule in turn. A failing schedule is recorded and the rest
 * still run. Returns null when a previous run is still going.
 */
export async function runMarketRefresh(apiUrl: string, now: Date, deps: RefreshDeps = realRefreshDeps, trigger = "cron") {
  const id = await deps.begin(trigger);
  if (!id) return null;
  const schedules = dueSchedules(now);
  const results: Array<{ schedule: string; ok: boolean; error?: string }> = [];
  for (const schedule of schedules) {
    try {
      // Tiingo's limits are per hour and per day, so the script's 8-second
      // spacing is not needed; a short pause keeps requests polite.
      await deps.refresh({ apiUrl, schedule, requestDelayMs: 1000, now });
      results.push({ schedule, ok: true });
    } catch (error) {
      results.push({ schedule, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const failed = results.filter((result) => !result.ok);
  await deps.finish(id, {
    status: failed.length ? "failed" : "succeeded",
    summary: { schedules: results },
    error: failed.length ? failed.map((result) => result.error).join(" | ") : undefined,
  });
  return results;
}
