// Pauses running strategies whose rules are a Pro-only preset when their owner
// no longer has Pro (a trial or a subscription ended). Open trades keep being
// managed to their exits by the runner; nothing new opens. Resuming needs Pro.

import type { PoolClient } from "pg";
import { presetPlanBlock } from "@trademind/shared/strategy-dsl/pro-presets";
import { livePlanSql } from "../auth";
import { billingEnabled } from "../billing/config";
import { getEntitlements } from "../entitlements";
import { notify } from "../mail/notifications";
import { getPool } from "../market-data-store";
import { cancelWaitingOrders } from "./deployments-store";

type Db = Pick<PoolClient, "query">;

type Row = { id: string; user_id: string; name: string; definition: unknown; role: "user" | "staff" | "superadmin"; plan: string; permissions: string[] };

export async function pausePlanBlockedDeployments(db: Db = getPool(), deps: { notify: typeof notify } = { notify }) {
  const rows = await db.query<Row>(
    `SELECT d.id, d.user_id, d.name, v.definition, users.role, ${livePlanSql(billingEnabled())} AS plan,
            CASE WHEN users.role = 'staff'
                 THEN COALESCE((SELECT array_agg(sp.permission) FROM staff_permissions AS sp WHERE sp.user_id = users.id), '{}')
                 ELSE '{}'::text[] END AS permissions
       FROM strategy_deployments AS d
       JOIN tester_strategy_versions AS v ON v.id = d.version_id
       JOIN auth_users AS users ON users.id = d.user_id
      WHERE d.status = 'active'`,
  );
  let paused = 0;
  for (const row of rows.rows) {
    const { planId } = getEntitlements({ plan: row.plan === "pro" ? "pro" : "free", role: row.role, permissions: row.permissions });
    const reason = presetPlanBlock(planId, row.definition);
    if (!reason) continue;
    const message = `${reason} It was paused because this account is no longer on Pro; open trades still close normally.`;
    const updated = await db.query(
      "UPDATE strategy_deployments SET status = 'paused', paused_reason = $2, updated_at = now() WHERE id = $1 AND status = 'active'",
      [row.id, message.slice(0, 300)],
    );
    if (!updated.rowCount) continue;
    await cancelWaitingOrders(db, row.id, "The strategy was paused: this account is no longer on Pro.");
    await db.query("INSERT INTO deployment_events (deployment_id, user_id, kind, detail) VALUES ($1, $2, 'paused', $3::jsonb)", [
      row.id,
      row.user_id,
      JSON.stringify({ reason: "plan", message }),
    ]);
    await deps
      .notify(row.user_id, { category: "account", title: `${row.name} was paused`, body: message, link: "/billing", dedupeKey: `plan-paused:${row.id}` }, db)
      .catch((error: unknown) => console.warn("A plan pause notice could not be sent.", error));
    paused += 1;
  }
  return { paused };
}
