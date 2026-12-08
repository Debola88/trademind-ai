// The public status page: whether each part of the service is working, in
// plain words. Only states are published, never internal numbers or errors.

import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

export type ComponentState = "operational" | "degraded" | "down" | "paused" | "closed";
export type StatusComponent = { id: string; name: string; state: ComponentState; note: string };

/**
 * Forex trades from Sunday 22:00 to Friday 22:00 UTC (21:00 in northern
 * summer). Treat Friday 22:00 to Sunday 22:00 UTC as closed, plus an hour
 * either side so the summer shift and the first candle never raise an alarm.
 */
export function forexClosed(now: Date) {
  const day = now.getUTCDay();
  const hour = now.getUTCHours();
  if (day === 6) return true;
  if (day === 5 && hour >= 21) return true;
  if (day === 0 && hour < 23) return true;
  return false;
}

type Inputs = {
  now: Date;
  /** Newest hourly candle across all markets. */
  latestHourly: Date | null;
  /** Last successful run of each background job that matters to users. */
  lastOk: Record<string, Date | null>;
  /** Runs of those jobs in the last hour, and how many failed. */
  recent: Record<string, { runs: number; failed: number }>;
  emailBacklogOld: number;
  /** Emails finished in the last 24 hours: sent and failed. */
  email24: { sent: number; failed: number };
  brokerPaused: boolean;
};

const hoursSince = (from: Date | null, now: Date) => (from ? (now.getTime() - from.getTime()) / 3_600_000 : Infinity);

/** The decision, kept separate from the database so it can be tested. */
export function decideStatus(input: Inputs): StatusComponent[] {
  const { now } = input;
  const closed = forexClosed(now);
  const dataAge = hoursSince(input.latestHourly, now);
  const market: StatusComponent = closed
    ? { id: "market-data", name: "Market prices", state: "closed", note: "The forex market is closed for the weekend; prices resume Sunday evening (UTC)." }
    : dataAge <= 3
      ? { id: "market-data", name: "Market prices", state: "operational", note: "Prices are up to date." }
      : dataAge <= 8
        ? { id: "market-data", name: "Market prices", state: "degraded", note: "Prices are arriving late. Charts and signals may lag." }
        : { id: "market-data", name: "Market prices", state: "down", note: "Prices are not updating. We are working on it." };

  const runner = input.recent["run-strategies"] ?? { runs: 0, failed: 0 };
  const runnerAge = hoursSince(input.lastOk["run-strategies"] ?? null, now);
  const strategies: StatusComponent =
    runnerAge <= 1.5 && runner.failed <= runner.runs / 2
      ? { id: "strategies", name: "Running strategies and signals", state: "operational", note: "Strategies are being checked on schedule." }
      : runnerAge <= 6
        ? { id: "strategies", name: "Running strategies and signals", state: "degraded", note: "Checks are running late or some are failing. New signals may be delayed." }
        : { id: "strategies", name: "Running strategies and signals", state: "down", note: "Strategies are not being checked right now. We are working on it." };

  const brokerAge = hoursSince(input.lastOk["reconcile-orders"] ?? null, now);
  const broker: StatusComponent = input.brokerPaused
    ? { id: "broker", name: "Broker trading", state: "paused", note: "New broker orders are paused by the team. Open positions keep their stop-loss and take-profit at your broker." }
    : brokerAge <= 1.5
      ? { id: "broker", name: "Broker trading", state: "operational", note: "Orders are being placed and tracked." }
      : { id: "broker", name: "Broker trading", state: "degraded", note: "Order tracking is running late. Your broker still holds your stop-loss and take-profit." };

  const finished = input.email24.sent + input.email24.failed;
  const failingShare = finished ? input.email24.failed / finished : 0;
  const email: StatusComponent =
    finished >= 3 && failingShare >= 0.5
      ? { id: "email", name: "Email", state: "degraded", note: "Many emails are not being delivered. Alerts still appear in the app." }
      : input.emailBacklogOld > 0
        ? { id: "email", name: "Email", state: "degraded", note: "Some emails are delayed." }
        : { id: "email", name: "Email", state: "operational", note: "Emails are being sent." };

  return [
    { id: "app", name: "Website and app", state: "operational", note: "You are reading this, so the app is up." },
    market,
    strategies,
    broker,
    email,
  ];
}

const SEVERITY: Record<ComponentState, number> = { operational: 0, closed: 0, paused: 1, degraded: 1, down: 2 };

export function overallState(components: StatusComponent[]): "operational" | "degraded" | "down" {
  const worst = Math.max(...components.map((component) => SEVERITY[component.state]));
  return worst === 0 ? "operational" : worst === 1 ? "degraded" : "down";
}

let cache: { at: number; value: Awaited<ReturnType<typeof loadStatus>> } | null = null;

async function loadStatus(db: Db, now: Date) {
  const jobs = ["run-strategies", "reconcile-orders"];
  const [candles, lastOk, recent, backlog, email24, pause, notices] = await Promise.all([
    db.query<{ latest: Date | null }>("SELECT MAX(latest_candle_time) AS latest FROM market_candle_syncs WHERE timeframe = '1h'"),
    db.query<{ job: string; at: Date }>("SELECT job, MAX(finished_at) AS at FROM job_runs WHERE status = 'succeeded' AND job = ANY($1) GROUP BY job", [jobs]),
    db.query<{ job: string; runs: number; failed: number }>(
      "SELECT job, COUNT(*)::int AS runs, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed FROM job_runs WHERE job = ANY($1) AND started_at > now() - interval '1 hour' GROUP BY job",
      [jobs],
    ),
    db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM email_outbox WHERE status IN ('queued', 'sending') AND created_at < now() - interval '30 minutes'"),
    db.query<{ sent: number; failed: number }>(
      "SELECT COUNT(*) FILTER (WHERE status = 'sent')::int AS sent, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed FROM email_outbox WHERE created_at > now() - interval '24 hours'",
    ),
    db.query<{ value: { paused?: boolean } }>("SELECT value FROM platform_settings WHERE key = 'broker_execution_paused'").catch(() => ({ rows: [] as Array<{ value: { paused?: boolean } }> })),
    db
      .query<{ body: string; tone: string; starts_at: Date }>("SELECT body, tone, starts_at FROM announcements WHERE audience = 'all' AND starts_at <= now() AND ends_at > now() ORDER BY starts_at DESC LIMIT 3")
      .catch(() => ({ rows: [] as Array<{ body: string; tone: string; starts_at: Date }> })),
  ]);
  const components = decideStatus({
    now,
    latestHourly: candles.rows[0]?.latest ?? null,
    lastOk: Object.fromEntries(lastOk.rows.map((row) => [row.job, row.at])),
    recent: Object.fromEntries(recent.rows.map((row) => [row.job, { runs: row.runs, failed: row.failed }])),
    emailBacklogOld: backlog.rows[0]?.n ?? 0,
    email24: email24.rows[0] ?? { sent: 0, failed: 0 },
    brokerPaused: pause.rows[0]?.value?.paused === true,
  });
  return {
    overall: overallState(components),
    components,
    notices: notices.rows.map((row) => ({ body: row.body, tone: row.tone, since: row.starts_at.toISOString() })),
    checkedAt: now.toISOString(),
  };
}

/** The public status, cached for a minute so the page cannot be used to load the database. */
export async function publicStatus(db: Db = getPool(), now = new Date()) {
  if (cache && now.getTime() - cache.at < 60_000) return cache.value;
  const value = await loadStatus(db, now);
  cache = { at: now.getTime(), value };
  return value;
}
