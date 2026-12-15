// "Download my data": everything the app holds about one account, as JSON.
// Secrets are never included: no password hash, authenticator secret, recovery
// codes, broker credentials or session tokens.

import type { PoolClient } from "pg";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import { livePlanSql } from "./auth";
import { billingEnabled } from "./billing/config";
import { getEntitlements } from "./entitlements";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

/** Runs a query, giving an empty list when its table does not exist on this deployment. */
async function rows(db: Db, sql: string, params: unknown[]) {
  try {
    return (await db.query(sql, params)).rows;
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return [];
    throw error;
  }
}

export async function exportAccountData(userId: string, db: Db = getPool()) {
  const profile = await rows(
    db,
    `SELECT id, email, username, display_name, bio, country, role, plan, created_at, email_verified_at, last_seen_at,
            trial_ends_at, comp_pro_until, terms_version, privacy_version, consented_at, totp_enabled_at IS NOT NULL AS two_step_sign_in
       FROM auth_users WHERE id = $1`,
    [userId],
  );
  if (profile.length === 0) return null;
  // Pro-only presets' rules are part of Pro, not the account's own data: withheld unless the account is on Pro now.
  const access = await rows(
    db,
    `SELECT users.role, ${livePlanSql(billingEnabled())} AS plan,
            COALESCE((SELECT array_agg(sp.permission) FROM staff_permissions AS sp WHERE sp.user_id = users.id), '{}') AS permissions
       FROM auth_users AS users WHERE users.id = $1`,
    [userId],
  );
  const { planId } = getEntitlements({ plan: access[0]?.plan === "pro" ? "pro" : "free", role: access[0]?.role, permissions: access[0]?.permissions ?? [] });
  const withhold = <T extends { definition?: unknown }>(row: T) =>
    presetPlanBlock(planId, row.definition) ? { ...row, definition: "Withheld: a Pro-only preset's rules come with the Pro plan." } : row;
  // One after another, not all at once: the pool holds a single connection and a
  // query waiting its turn gives up after 5 seconds, so 16 queued at once failed
  // on slower connections.
  const queries = [
    () => rows(db, "SELECT kind, version, granted, created_at FROM consent_records WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, name, definition, created_at, updated_at FROM tester_strategies WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, strategy_id, definition, created_at FROM tester_strategy_versions WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, version_id, pairs, settings, status, report, created_at, completed_at FROM tester_runs WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, strategy_id, version_id, name, instruments, mode, status, paused_reason, created_at, stopped_at FROM strategy_deployments WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, deployment_id, symbol, direction, entry_timeframe, signal_time, entry_reference, stop_loss, take_profit, status, status_reason FROM strategy_signals WHERE user_id = $1 ORDER BY signal_time", [userId]),
    // Manual paper trades belong to the user through session_id; strategy ones through their deployment.
    () => rows(db, "SELECT p.* FROM paper_trades AS p WHERE p.session_id = $1 OR p.deployment_id IN (SELECT id FROM strategy_deployments WHERE user_id = $1) ORDER BY p.opened_at", [userId]),
    () => rows(db, "SELECT id, broker, environment, label, account_id, account_currency, status, created_at FROM broker_connections WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT id, symbol, direction, units, planned_entry, stop_loss, take_profit, state, fill_price, close_price, realized_pnl, account_currency, exit_reason, created_at, closed_at FROM order_intents WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT m.id, c.kind AS channel_kind, c.slug AS channel, m.body, m.created_at, m.edited_at, m.deleted_at FROM messages AS m JOIN channels AS c ON c.id = m.channel_id WHERE m.author_id = $1 ORDER BY m.created_at", [userId]),
    () => rows(db, `SELECT u.username, c.status, c.created_at FROM user_connections AS c JOIN auth_users AS u ON u.id = CASE WHEN c.requester_id = $1 THEN c.addressee_id ELSE c.requester_id END
               WHERE c.requester_id = $1 OR c.addressee_id = $1`, [userId]),
    () => rows(db, "SELECT u.username, b.created_at FROM user_blocks AS b JOIN auth_users AS u ON u.id = b.blocked_id WHERE b.blocker_id = $1", [userId]),
    () => rows(db, "SELECT category, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at", [userId]),
    () => rows(db, "SELECT provider, amount, currency, status, occurred_at FROM billing_payments WHERE user_id = $1 ORDER BY occurred_at", [userId]),
    () => rows(db, "SELECT provider, plan, quantity, status, current_period_end, cancel_at_period_end, price_amount, currency, billing_interval, created_at FROM billing_subscriptions WHERE user_id = $1", [userId]),
    () => rows(db, "SELECT deployment_id, seq, kind, source_key, payload, recorded_at, prev_hash, entry_hash FROM track_record_entries WHERE user_id = $1 ORDER BY deployment_id, seq", [userId]),
    () => rows(db, "SELECT trade_kind, trade_id, followed_plan, moods, tags, lesson, created_at, updated_at FROM trade_journal WHERE user_id = $1 ORDER BY created_at", [userId]),
  ];
  const results: unknown[][] = [];
  for (const query of queries) results.push(await query());
  const [consents, strategies, versions, runs, deployments, signals, paperTrades, brokerConnections, brokerOrders, messages, connections, blocks, notifications, payments, subscriptions, trackRecord, journal] = results as Array<Array<Record<string, unknown>>>;
  return {
    exportedAt: new Date().toISOString(),
    notes: "Amounts in payments are in the smallest unit of the currency (cents, kobo). Passwords, authenticator secrets and broker login details are never exported.",
    profile: profile[0],
    consents,
    strategies: strategies.map(withhold),
    testedVersions: versions.map(withhold),
    tests: runs,
    runningStrategies: deployments,
    signals,
    paperTrades,
    tradeJournal: journal,
    trackRecord,
    brokerConnections,
    brokerOrders,
    community: { messages, connections, blocks },
    notifications,
    billing: { subscriptions, payments },
  };
}
