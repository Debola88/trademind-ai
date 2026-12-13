// Reminders around the end of the free Pro trial, sent from the daily job.
// One message per user per stage, whichever day the job happens to run:
//
//   left3   3 days or less before it ends   bell + email
//   left1   1 day or less before it ends    bell
//   ended   it has just ended (under 3 days) bell + email
//   after3  3 or more days after it ended   bell + email
//   after21 3 weeks after                   bell only: the last nudge, not worth an email
//
// The wording says only what is true: strategies above the Free allowance are
// locked, not deleted, and open again the moment the user subscribes.

import type { PoolClient } from "pg";
import { paidSubscriptionSql } from "../billing/entitlement";
import { getEntitlements } from "../entitlements";
import { notify } from "./notifications";
import { siteUrl } from "../email";

type Db = Pick<PoolClient, "query">;

export type TrialStage = "left3" | "left1" | "ended" | "after3" | "after21";
const DAY_MS = 24 * 60 * 60 * 1000;
const EMAILED: ReadonlySet<TrialStage> = new Set(["left3", "ended", "after3"]);

/** Which stage a trial that ends at `endsAt` is in at `now`, or null when no reminder is due. */
export function trialStage(endsAt: Date, now: Date): TrialStage | null {
  const left = endsAt.getTime() - now.getTime();
  if (left > 3 * DAY_MS) return null;
  if (left > 0) return left <= DAY_MS ? "left1" : "left3";
  const age = -left;
  if (age < 3 * DAY_MS) return "ended";
  if (age < 21 * DAY_MS) return "after3";
  if (age < 35 * DAY_MS) return "after21";
  return null;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The wording of one reminder, from where this user stands. */
export function trialMessage(stage: TrialStage, saved: number, tests: number, allowance: number) {
  const locked = Math.max(0, saved - allowance);
  const progress = saved > 0 ? `You have saved ${plural(saved, "strategy", "strategies")} and run ${plural(tests, "test", "tests")}.` : "You have not saved a strategy yet.";
  const after =
    locked > 0
      ? `On the Free plan ${allowance} stay open and ${locked} are locked until you subscribe. They are kept, and open again the moment you do.`
      : "On the Free plan your saved strategies stay open, but running more than one at a time, live accounts, MetaTrader and the Pro tools stop.";
  switch (stage) {
    case "left3":
      return { headline: "Your Pro trial ends in 3 days", intro: progress, detail: `After that: ${after}` };
    case "left1":
      return { headline: "Your Pro trial ends tomorrow", intro: progress, detail: `After that: ${after}` };
    case "ended":
      return { headline: "Your Pro trial has ended", intro: progress, detail: locked > 0 ? after : "Your account is on the Free plan now. Subscribe to bring the Pro tools back." };
    case "after3":
      return {
        headline: locked > 0 ? `${plural(locked, "strategy is", "strategies are")} still locked` : "Your Pro tools are waiting",
        intro: progress,
        detail: locked > 0 ? `${after}` : "Subscribe to Pro to bring back every market, live accounts, MetaTrader and the full toolkit.",
      };
    case "after21":
      return { headline: "Your saved work is still here", intro: progress, detail: locked > 0 ? after : "Subscribe to Pro whenever you want the full toolkit back." };
  }
}

type Row = { id: string; trial_ends_at: Date; saved: string; tests: string };

export async function sendTrialReminders({ db, now }: { db: Db; now: Date }) {
  const due = await db.query<Row>(
    `SELECT u.id, u.trial_ends_at,
            (SELECT COUNT(*) FROM tester_strategies s WHERE s.user_id = u.id)::text AS saved,
            (SELECT COUNT(*) FROM tester_runs r WHERE r.user_id = u.id AND r.status = 'completed' AND r.settings->>'check' IS NULL)::text AS tests
       FROM auth_users u
      WHERE u.is_active = true AND u.role = 'user' AND u.plan <> 'pro'
        AND u.trial_ends_at IS NOT NULL
        AND u.trial_ends_at > $1::timestamptz - interval '35 days' AND u.trial_ends_at <= $1::timestamptz + interval '3 days'
        AND (u.comp_pro_until IS NULL OR u.comp_pro_until <= $1)
        AND NOT ${paidSubscriptionSql("u.id")}`,
    [now],
  );
  const allowance = getEntitlements({ plan: "free" }).limits.savedStrategies;
  const sent: Partial<Record<TrialStage, number>> = {};
  for (const row of due.rows) {
    const stage = trialStage(row.trial_ends_at, now);
    if (!stage) continue;
    const message = trialMessage(stage, Number(row.saved), Number(row.tests), allowance);
    const dedupeKey = `trial:${stage}`;
    const already = await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND dedupe_key = $2", [row.id, dedupeKey]);
    if ((already.rowCount ?? 0) > 0) continue;
    await notify(row.id, {
      category: "account",
      title: message.headline,
      body: `${message.intro} ${message.detail}`,
      link: "/billing",
      dedupeKey,
      ...(EMAILED.has(stage) ? { email: { template: "trial-reminder", variables: { ...message, billingUrl: `${siteUrl()}/billing` } } } : {}),
    }, db);
    sent[stage] = (sent[stage] ?? 0) + 1;
  }
  return sent;
}
