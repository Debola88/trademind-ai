// Brings what a user has running into line with their plan once it shrinks,
// as when the free trial ends or a subscription is cancelled. Nothing is
// deleted: strategies stay saved (locked above the plan's allowance), open
// trades keep being managed to their exits, and subscribing again lets the
// user resume. What stops is anything new, and anything that costs money.
//
//   - strategies on a locked saved strategy are paused;
//   - strategies beyond the plan's "running at once" limit are paused;
//   - strategies on live accounts are paused without Pro;
//   - MetaTrader connections are removed without Pro (each costs about $3 a
//     month at MetaApi), unless positions are still open on them: those wait
//     for the next run, so nothing is cut loose from a live position.

import type { PoolClient } from "pg";
import { livePlanSql } from "../auth";
import { billingEnabled } from "../billing/config";
import { disconnect } from "../brokers/connections-store";
import { removeForConnection } from "../brokers/metaapi-managed";
import { getEntitlements } from "../entitlements";
import { notify } from "../mail/notifications";
import { getPool } from "../market-data-store";
import { lockedStrategyIds, planLockMessage } from "../tester-store";
import { cancelWaitingOrders } from "./deployments-store";

type Db = Pick<PoolClient, "query">;

type UserRow = { id: string; role: "user" | "staff" | "superadmin"; plan: string; permissions: string[] };
type DeploymentRow = { id: string; name: string; strategy_id: string | null; mode: string; broker: string | null; environment: string | null };

export async function limitAccountsToPlan(db: Db = getPool(), deps: { notify: typeof notify } = { notify }) {
  const users = await db.query<UserRow>(
    `SELECT users.id, users.role, ${livePlanSql(billingEnabled())} AS plan,
            CASE WHEN users.role = 'staff'
                 THEN COALESCE((SELECT array_agg(sp.permission) FROM staff_permissions AS sp WHERE sp.user_id = users.id), '{}')
                 ELSE '{}'::text[] END AS permissions
       FROM auth_users AS users
      WHERE users.is_active = true
        AND (EXISTS (SELECT 1 FROM strategy_deployments d WHERE d.user_id = users.id AND d.status = 'active')
             OR EXISTS (SELECT 1 FROM broker_connections c WHERE c.user_id = users.id AND c.broker = 'metaapi' AND c.status <> 'disconnected'))`,
  );
  let pausedDeployments = 0;
  let removedConnections = 0;
  let waitingForPositions = 0;
  for (const user of users.rows) {
    const { planId, limits } = getEntitlements({ plan: user.plan === "pro" ? "pro" : "free", role: user.role, permissions: user.permissions });
    const locked = await lockedStrategyIds(user.id, limits.savedStrategies, db);

    const active = await db.query<DeploymentRow>(
      `SELECT d.id, d.name, d.strategy_id, d.mode, c.broker, c.environment
         FROM strategy_deployments AS d
         LEFT JOIN broker_connections AS c ON c.id = d.broker_connection_id
        WHERE d.user_id = $1 AND d.status = 'active'
        ORDER BY d.created_at, d.id`,
      [user.id],
    );
    let kept = 0;
    for (const row of active.rows) {
      let reason: string | null = null;
      if (row.strategy_id && locked.has(row.strategy_id)) reason = planLockMessage(limits.savedStrategies);
      else if (row.environment === "live" && planId !== "pro") reason = "Live accounts are part of Pro.";
      else if (row.broker === "metaapi" && !limits.metatraderLogin) reason = "Connecting MetaTrader is part of Pro.";
      else if (kept >= limits.activeDeployments) reason = `Your plan runs ${limits.activeDeployments} ${limits.activeDeployments === 1 ? "strategy" : "strategies"} at a time.`;
      if (!reason) {
        kept += 1;
        continue;
      }
      const message = `${reason} It was paused because this account's plan changed; open trades still close normally. Subscribe to Pro to resume.`;
      const updated = await db.query(
        "UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now() WHERE id = $1 AND status = 'active'",
        [row.id, message.slice(0, 300)],
      );
      if (!updated.rowCount) continue;
      await cancelWaitingOrders(db, row.id, "The strategy was paused: this account's plan changed.");
      await db.query("INSERT INTO deployment_events (deployment_id, user_id, kind, detail) VALUES ($1, $2, 'paused', $3::jsonb)", [
        row.id,
        user.id,
        JSON.stringify({ reason: "plan", message }),
      ]);
      await deps
        .notify(user.id, { category: "account", title: `${row.name} was paused`, body: message, link: "/billing", dedupeKey: `plan-limit-paused:${row.id}` }, db)
        .catch((error: unknown) => console.warn("A plan pause notice could not be sent.", error));
      pausedDeployments += 1;
    }

    if (!limits.metatraderLogin) {
      const connections = await db.query<{ id: string; label: string }>(
        "SELECT id, label FROM broker_connections WHERE user_id = $1 AND broker = 'metaapi' AND status <> 'disconnected'",
        [user.id],
      );
      for (const connection of connections.rows) {
        const open = await db.query("SELECT 1 FROM order_intents WHERE connection_id = $1 AND user_id = $2 AND state = 'open' LIMIT 1", [connection.id, user.id]);
        if ((open.rowCount ?? 0) > 0) {
          waitingForPositions += 1;
          continue;
        }
        if (!(await disconnect(user.id, connection.id, db))) continue;
        await removeForConnection(db, connection.id).catch((error: unknown) => console.error("MetaApi account removal failed", error));
        await deps
          .notify(user.id, {
            category: "account",
            title: "Your MetaTrader connection was removed",
            body: "Connecting MetaTrader is part of Pro. Subscribe and connect it again whenever you like; your strategies are kept.",
            link: "/billing",
            dedupeKey: `plan-metatrader:${connection.id}`,
          }, db)
          .catch((error: unknown) => console.warn("A plan notice could not be sent.", error));
        removedConnections += 1;
      }
    }
  }
  return { pausedDeployments, removedConnections, waitingForPositions };
}
