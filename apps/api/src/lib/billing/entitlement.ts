import type { SubscriptionStatus } from "./types";

// Who counts as a paying subscriber.
//
//  - active / trialing: entitled while the paid period has not run out; a
//    3-day grace covers a renewal webhook that arrives late.
//  - past_due: the latest payment failed; entitled for the same grace after
//    the period end, so a card that is fixed in time loses nothing.
//  - canceled: the customer cancelled but already paid; entitled until the
//    paid period ends.
//  - incomplete / expired: never entitled.
//
// isEntitled and ENTITLED_SQL state the same rule, once for code and tests and
// once for the database query that decides a signed-in user's plan.
export const GRACE_DAYS = 3;
const GRACE_MS = GRACE_DAYS * 24 * 60 * 60 * 1000;

export function isEntitled(
  subscription: { status: SubscriptionStatus; currentPeriodEnd: Date | null },
  now: Date = new Date(),
): boolean {
  const end = subscription.currentPeriodEnd?.getTime() ?? null;
  const at = now.getTime();
  switch (subscription.status) {
    case "active":
    case "trialing":
      return end === null || end > at - GRACE_MS;
    case "past_due":
      return end !== null && end > at - GRACE_MS;
    case "canceled":
      return end !== null && end > at;
    default:
      return false;
  }
}

/** The same rule as SQL over a row aliased `s` from billing_subscriptions. */
export const ENTITLED_SQL = `(
  (s.status IN ('active', 'trialing')
     AND (s.current_period_end IS NULL OR s.current_period_end > now() - interval '${GRACE_DAYS} days'))
  OR (s.status = 'past_due' AND s.current_period_end > now() - interval '${GRACE_DAYS} days')
  OR (s.status = 'canceled' AND s.current_period_end > now())
)`;

/** Entitled AND a Pro subscription (a seat purchase is entitled too, but is not Pro). */
export const PRO_ENTITLED_SQL = `(s.plan = 'pro' AND ${ENTITLED_SQL})`;

/**
 * True when the user (`userColumn`, e.g. "u.id") holds a paid subscription
 * that currently gives Pro. Paying never changes auth_users.plan, so any
 * query that asks "is this person Pro?" must include this as well.
 */
export function paidSubscriptionSql(userColumn: string) {
  if (!/^[a-z_]+(\.[a-z_]+)?$/.test(userColumn)) throw new Error("Bad column name.");
  return `EXISTS (SELECT 1 FROM billing_subscriptions AS s WHERE s.user_id = ${userColumn} AND ${PRO_ENTITLED_SQL})`;
}
