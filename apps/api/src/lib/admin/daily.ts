// The admin console's daily housekeeping, run after market refreshes (it does
// its work at most once a day):
//   - a snapshot of the headline numbers in metrics_daily, so charts have
//     history that survives deleted accounts;
//   - a reminder to people whose free Pro ends within 3 days;
//   - the reminders around the end of the free trial (mail/trial-reminders.ts).

import type { PoolClient } from "pg";
import { notify } from "../mail/notifications";
import { sendTrialReminders } from "../mail/trial-reminders";
import { getMoney } from "./money";
import { getOverview } from "./overview";
import { paidSubscriptionSql } from "../billing/entitlement";

type Db = Pick<PoolClient, "query">;

export async function runDailyAdmin({ db, now }: { db: Db; now: Date }) {
  const today = now.toISOString().slice(0, 10);
  let snapshot = false;
  const exists = await db.query("SELECT 1 FROM metrics_daily WHERE day = $1", [today]);
  if ((exists.rowCount ?? 0) === 0) {
    const overview = await getOverview(db);
    const money = await getMoney(db);
    const data = {
      users: overview.users,
      active: overview.active,
      strategies: overview.strategies,
      trading: overview.trading,
      money: money.available
        ? money.currencies.map((item) => ({ currency: item.currency, mrr: item.mrr, activeSubscriptions: item.activeSubscriptions, payingUsers: item.payingUsers }))
        : [],
    };
    await db.query("INSERT INTO metrics_daily (day, data) VALUES ($1, $2::jsonb) ON CONFLICT (day) DO NOTHING", [today, JSON.stringify(data)]);
    snapshot = true;
  }

  const ending = await db.query<{ id: string; comp_pro_until: Date }>(
    `UPDATE auth_users SET comp_reminder_sent_at = now()
      WHERE plan <> 'pro' AND NOT ${paidSubscriptionSql("auth_users.id")} AND comp_reminder_sent_at IS NULL
        AND comp_pro_until > $1 AND comp_pro_until <= $1::timestamptz + interval '3 days'
      RETURNING id, comp_pro_until`,
    [now],
  );
  for (const row of ending.rows) {
    const when = row.comp_pro_until.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    await notify(row.id, {
      category: "account",
      title: `Your free Pro ends on ${when}`,
      body: "After that your account moves to the Free plan. Your strategies and results are kept; any above the Free allowance are locked until you subscribe.",
      link: "/billing",
      dedupeKey: `comp-ending:${row.id}:${row.comp_pro_until.toISOString().slice(0, 10)}`,
    }, db);
  }
  const trialReminders = await sendTrialReminders({ db, now });
  return { snapshot, compReminders: ending.rowCount ?? 0, trialReminders };
}
