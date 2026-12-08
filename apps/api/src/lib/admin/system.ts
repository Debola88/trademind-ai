// Admin console: system health and security. Background jobs, market data
// freshness, email delivery, AI usage, the switches in force, and signs of
// abuse (lockouts, many sign-ups from one network, staff without two-step).

import type { PoolClient } from "pg";
import { FLAG_NAMES, flagEnvName, isEnabled } from "@trademind/shared/flags";
import { billingEnabled } from "../billing/config";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export async function getSystemHealth(db: Db = getPool()) {
  const [jobs, recentFailures, freshness, email, suppressions, ai, lockouts, networks, staff, migrations, trials] = await Promise.all([
    db.query<{ job: string; runs: number; failed: number; last_started: Date; last_status: string; avg_seconds: number | null }>(
      `SELECT job, COUNT(*)::int AS runs, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
              MAX(started_at) AS last_started,
              (ARRAY_AGG(status ORDER BY started_at DESC))[1] AS last_status,
              AVG(EXTRACT(EPOCH FROM finished_at - started_at))::float AS avg_seconds
         FROM job_runs WHERE started_at > now() - interval '7 days' GROUP BY job ORDER BY job`,
    ),
    db.query<{ id: string; job: string; error: string | null; started_at: Date }>(
      "SELECT id, job, error, started_at FROM job_runs WHERE status = 'failed' ORDER BY started_at DESC LIMIT 20",
    ),
    db.query<{ symbol: string; timeframe: string; latest: Date | null; synced_at: Date | null; stored: string }>(
      "SELECT symbol, timeframe, latest_candle_time AS latest, synced_at, candles_stored::text AS stored FROM market_candle_syncs ORDER BY symbol, timeframe",
    ),
    db.query<{ status: string; count: number }>(
      "SELECT status, COUNT(*)::int AS count FROM email_outbox WHERE created_at > now() - interval '7 days' GROUP BY status ORDER BY status",
    ),
    db.query<{ reason: string; count: number }>("SELECT reason, COUNT(*)::int AS count FROM email_suppressions GROUP BY reason ORDER BY count DESC"),
    db.query<{ model: string | null; requests: number; invalid: number; avg_repairs: number | null }>(
      `SELECT model, COUNT(*)::int AS requests, COUNT(*) FILTER (WHERE NOT valid)::int AS invalid, AVG(repair_rounds)::float AS avg_repairs
         FROM nl_translations WHERE created_at > now() - interval '30 days' GROUP BY model ORDER BY requests DESC`,
    ).catch(() => ({ rows: [] as Array<{ model: string | null; requests: number; invalid: number; avg_repairs: number | null }> })),
    db.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM auth_login_attempts WHERE attempts > 10 AND window_started_at > now() - interval '15 minutes'"),
    db.query<{ network: string; accounts: number }>(
      `SELECT left(network_hash, 10) AS network, COUNT(*)::int AS accounts FROM signup_networks
        WHERE created_at > now() - interval '7 days' GROUP BY network_hash HAVING COUNT(*) >= 3 ORDER BY accounts DESC LIMIT 10`,
    ).catch(() => ({ rows: [] as Array<{ network: string; accounts: number }> })),
    db.query<{ email: string; role: string; two_factor: boolean }>(
      "SELECT email, role, totp_enabled_at IS NOT NULL AS two_factor FROM auth_users WHERE role IN ('staff', 'superadmin') ORDER BY email",
    ),
    db.query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY name").catch(() => ({ rows: [] as Array<{ name: string }> })),
    // New accounts refused a trial because their device already had one, and devices behind 3+ accounts.
    db.query<{ refused: number; shared_devices: number }>(
      `SELECT (SELECT COUNT(*) FROM auth_users WHERE created_at > now() - interval '30 days' AND trial_eligible = false AND role = 'user')::int AS refused,
              (SELECT COUNT(*) FROM (SELECT device_hash FROM account_devices GROUP BY kind, device_hash HAVING COUNT(DISTINCT user_id) >= 3) AS d)::int AS shared_devices`,
    ).catch(() => ({ rows: [{ refused: 0, shared_devices: 0 }] })),
  ]);
  const now = Date.now();
  return {
    jobs: jobs.rows.map((row) => ({ ...row, last_started: row.last_started.toISOString() })),
    recentFailures: recentFailures.rows.map((row) => ({ ...row, started_at: row.started_at.toISOString() })),
    freshness: freshness.rows.map((row) => ({
      symbol: row.symbol,
      timeframe: row.timeframe,
      latest: row.latest?.toISOString() ?? null,
      syncedAt: row.synced_at?.toISOString() ?? null,
      stored: Number(row.stored),
      ageHours: row.latest ? (now - row.latest.getTime()) / 3_600_000 : null,
    })),
    email: email.rows,
    suppressions: suppressions.rows,
    ai: ai.rows,
    security: {
      lockedOutNow: lockouts.rows[0]?.count ?? 0,
      busyNetworks: networks.rows,
      staffWithoutTwoFactor: staff.rows.filter((row) => !row.two_factor).map((row) => row.email),
      trialRefused30: trials.rows[0]?.refused ?? 0,
      sharedDevices: trials.rows[0]?.shared_devices ?? 0,
    },
    switches: [
      ...FLAG_NAMES.map((name) => ({ name: flagEnvName(name), on: isEnabled(name) })),
      { name: "NEXT_PUBLIC_BILLING_ENABLED", on: billingEnabled() },
      { name: "PUBLIC_SIGNUP_ENABLED", on: process.env.PUBLIC_SIGNUP_ENABLED === "true" },
      { name: "STRATEGY_RUNNER_DISABLED", on: process.env.STRATEGY_RUNNER_DISABLED === "true" },
      { name: "EMAIL_SENDER_DISABLED", on: process.env.EMAIL_SENDER_DISABLED === "true" },
    ],
    migrations: { applied: migrations.rows.length, latest: migrations.rows.at(-1)?.name ?? null },
  };
}
