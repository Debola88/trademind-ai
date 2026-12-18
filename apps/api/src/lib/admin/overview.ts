// Admin console home: the headline numbers and what needs attention.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { paidSubscriptionSql } from "../billing/entitlement";

const PAID = paidSubscriptionSql("auth_users.id");

type Db = Pick<PoolClient, "query">;

export async function getOverview(db: Db = getPool()) {
  const [users, activity, strategies, trading, community, jobs, stale, brokers, compEnding, daily] = await Promise.all([
    db.query<{ total: number; new_today: number; new_7: number; new_30: number; pro: number; comp: number; trial: number; staff: number; unconfirmed: number }>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS new_today,
              COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_7,
              COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_30,
              COUNT(*) FILTER (WHERE plan = 'pro' OR ${PAID})::int AS pro,
              COUNT(*) FILTER (WHERE plan <> 'pro' AND NOT ${PAID} AND comp_pro_until > now())::int AS comp,
              COUNT(*) FILTER (WHERE plan <> 'pro' AND NOT ${PAID} AND (comp_pro_until IS NULL OR comp_pro_until <= now()) AND trial_ends_at > now())::int AS trial,
              COUNT(*) FILTER (WHERE role IN ('staff', 'superadmin'))::int AS staff,
              COUNT(*) FILTER (WHERE email_verified_at IS NULL)::int AS unconfirmed
         FROM auth_users`,
    ),
    db.query<{ dau: number; wau: number; mau: number }>(
      `SELECT COUNT(DISTINCT user_id) FILTER (WHERE day = (now() AT TIME ZONE 'UTC')::date)::int AS dau,
              COUNT(DISTINCT user_id) FILTER (WHERE day > (now() AT TIME ZONE 'UTC')::date - 7)::int AS wau,
              COUNT(DISTINCT user_id)::int AS mau
         FROM user_activity_days WHERE day > (now() AT TIME ZONE 'UTC')::date - 30`,
    ),
    db.query<{ saved: number; tests_today: number; tests_30: number; running_signals: number; running_paper: number; running_broker: number }>(
      `SELECT (SELECT COUNT(*) FROM tester_strategies)::int AS saved,
              (SELECT COUNT(*) FROM tester_runs WHERE status = 'completed' AND completed_at >= date_trunc('day', now()))::int AS tests_today,
              (SELECT COUNT(*) FROM tester_runs WHERE status = 'completed' AND completed_at >= now() - interval '30 days')::int AS tests_30,
              (SELECT COUNT(*) FROM strategy_deployments WHERE status = 'active' AND mode = 'signals')::int AS running_signals,
              (SELECT COUNT(*) FROM strategy_deployments WHERE status = 'active' AND mode = 'paper')::int AS running_paper,
              (SELECT COUNT(*) FROM strategy_deployments WHERE status = 'active' AND mode = 'broker')::int AS running_broker`,
    ),
    db.query<{ orders_today: number; open_positions: number; failed_today: number; halted_users: number }>(
      `SELECT (SELECT COUNT(*) FROM order_intents WHERE created_at >= date_trunc('day', now()))::int AS orders_today,
              (SELECT COUNT(*) FROM order_intents WHERE state = 'open')::int AS open_positions,
              (SELECT COUNT(*) FROM order_intents WHERE state = 'failed' AND updated_at >= now() - interval '24 hours')::int AS failed_today,
              (SELECT COUNT(*) FROM auth_users WHERE trading_halted_at IS NOT NULL)::int AS halted_users`,
    ),
    db.query<{ open_reports: number; messages_7: number }>(
      `SELECT (SELECT COUNT(*) FROM community_reports WHERE status = 'open')::int AS open_reports,
              (SELECT COUNT(*) FROM messages WHERE created_at >= now() - interval '7 days' AND deleted_at IS NULL)::int AS messages_7`,
    ),
    db.query<{ job: string; error: string | null; started_at: Date }>(
      `SELECT DISTINCT ON (job) job, error, started_at FROM job_runs WHERE status = 'failed' AND started_at >= now() - interval '24 hours'
        ORDER BY job, started_at DESC`,
    ),
    db.query<{ symbol: string; timeframe: string; latest: Date }>(
      `SELECT symbol, timeframe, latest_candle_time AS latest FROM market_candle_syncs
        WHERE (timeframe = '1h' AND latest_candle_time < now() - interval '3 hours')
           OR (timeframe = '15min' AND latest_candle_time < now() - interval '1 hour')
           OR (timeframe = '1day' AND latest_candle_time < now() - interval '4 days')
        ORDER BY latest_candle_time LIMIT 20`,
    ),
    db.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM broker_connections WHERE status = 'error'"),
    db.query<{ id: string; email: string; username: string | null; comp_pro_until: Date }>(
      `SELECT id, email, username, comp_pro_until FROM auth_users
        WHERE plan <> 'pro' AND NOT ${PAID} AND comp_pro_until > now() AND comp_pro_until <= now() + interval '3 days' ORDER BY comp_pro_until LIMIT 20`,
    ),
    db.query<{ day: string; active: number; signups: number }>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              (SELECT COUNT(*) FROM user_activity_days AS a WHERE a.day = d.day)::int AS active,
              (SELECT COUNT(*) FROM auth_users AS u WHERE (u.created_at AT TIME ZONE 'UTC')::date = d.day)::int AS signups
         FROM generate_series((now() AT TIME ZONE 'UTC')::date - 29, (now() AT TIME ZONE 'UTC')::date, interval '1 day') AS d(day)`,
    ),
  ]);
  const u = users.rows[0];
  // Emails that gave up after their retries: the send-emails job itself still reports "succeeded".
  const failedEmails = await db.query<{ count: number; reason: string | null }>(
    `SELECT COUNT(*)::int AS count, (array_agg(last_error ORDER BY created_at DESC))[1] AS reason
       FROM email_outbox WHERE status = 'failed' AND created_at >= now() - interval '7 days'`,
  );
  const attention: Array<{ level: "warn" | "info"; text: string; link?: string }> = [];
  for (const job of jobs.rows) attention.push({ level: "warn", text: `The ${job.job} job failed${job.error ? `: ${job.error.slice(0, 140)}` : ""}.`, link: "/admin/system" });
  if (failedEmails.rows[0]?.count) {
    const { count, reason } = failedEmails.rows[0];
    attention.push({ level: "warn", text: `${count} email${count === 1 ? "" : "s"} failed to send in the last 7 days${reason ? ` (latest reason: ${reason.slice(0, 100)})` : ""}.`, link: "/admin/system" });
  }
  if (stale.rows.length) {
    attention.push({ level: "warn", text: `Market data is behind for ${stale.rows.length} market${stale.rows.length === 1 ? "" : "s"} (${stale.rows.slice(0, 4).map((row) => `${row.symbol} ${row.timeframe}`).join(", ")}).`, link: "/admin/system" });
  }
  if (brokers.rows[0]?.count) attention.push({ level: "warn", text: `${brokers.rows[0].count} broker connection${brokers.rows[0].count === 1 ? " is" : "s are"} broken.`, link: "/admin/trading" });
  if (trading.rows[0]?.failed_today) attention.push({ level: "warn", text: `${trading.rows[0].failed_today} broker order${trading.rows[0].failed_today === 1 ? "" : "s"} failed in the last 24 hours.`, link: "/admin/trading" });
  if (community.rows[0]?.open_reports) attention.push({ level: "info", text: `${community.rows[0].open_reports} community report${community.rows[0].open_reports === 1 ? " is" : "s are"} waiting.`, link: "/admin/community" });
  for (const row of compEnding.rows) {
    attention.push({ level: "info", text: `Free Pro for ${row.username ? `@${row.username}` : row.email} ends ${row.comp_pro_until.toISOString().slice(0, 10)}.`, link: `/admin/users/${row.id}` });
  }
  if (u.unconfirmed) attention.push({ level: "info", text: `${u.unconfirmed} account${u.unconfirmed === 1 ? " has" : "s have"} not confirmed their email.`, link: "/admin/users?status=unconfirmed" });
  return {
    users: { total: u.total, newToday: u.new_today, new7: u.new_7, new30: u.new_30, pro: u.pro, comp: u.comp, trial: u.trial, staff: u.staff },
    active: activity.rows[0],
    strategies: strategies.rows[0],
    trading: trading.rows[0],
    community: community.rows[0],
    attention,
    daily: daily.rows,
  };
}
