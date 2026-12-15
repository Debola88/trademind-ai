import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { ENTITLED_SQL, PRO_ENTITLED_SQL, isEntitled } from "./entitlement";
import type { NormalizedPayment, ParsedBillingEvent, Provider, SubscriptionStatus } from "./types";

type Db = Pick<PoolClient, "query">;

export type ApplyResult = "applied" | "duplicate" | "ignored";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Keeps a payment in the ledger. The user is found from our id on the
 * payment, the subscription or customer we already know, or the email. A
 * payment for nobody we know is still kept (user empty), so totals reconcile
 * with the provider. Returns whether it was new.
 */
async function recordPayment(db: Db, provider: Provider, payment: NormalizedPayment) {
  if (payment.status === "refunded") return recordRefund(db, provider, payment);
  let userId: string | null = null;
  if (payment.userId && UUID.test(payment.userId)) {
    userId = (await db.query<{ id: string }>("SELECT id FROM auth_users WHERE id = $1", [payment.userId])).rows[0]?.id ?? null;
  }
  if (!userId && (payment.subscriptionId || payment.customerId)) {
    const known = await db.query<{ user_id: string }>(
      `SELECT user_id FROM billing_subscriptions
        WHERE provider = $1 AND (provider_subscription_id = $2 OR provider_customer_id = $3)
        ORDER BY updated_at DESC LIMIT 1`,
      [provider, payment.subscriptionId, payment.customerId],
    );
    userId = known.rows[0]?.user_id ?? null;
  }
  if (!userId && payment.email) {
    userId = (await db.query<{ id: string }>("SELECT id FROM auth_users WHERE email = $1", [payment.email])).rows[0]?.id ?? null;
  }
  const subscriptionId = payment.subscriptionId;
  const inserted = await db.query(
    `INSERT INTO billing_payments (provider, provider_payment_id, user_id, provider_subscription_id, amount, currency, status, occurred_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (provider, provider_payment_id, status) DO NOTHING`,
    [provider, payment.paymentId, userId, subscriptionId, payment.amount, payment.currency, payment.status, payment.occurredAt ?? new Date()],
  );
  return (inserted.rowCount ?? 0) > 0;
}

/**
 * Keeps a refund, but only of a payment already in the ledger: only Pro
 * charges are recorded as paid, so a refund of anything else on the same
 * provider account is ignored. The refund takes the user and subscription of
 * the payment it refunds.
 */
async function recordRefund(db: Db, provider: Provider, payment: NormalizedPayment) {
  const refundOf = payment.refundOf ?? null;
  if (!refundOf) return false;
  const original = (
    await db.query<{ user_id: string | null; provider_subscription_id: string | null; currency: string }>(
      "SELECT user_id, provider_subscription_id, currency FROM billing_payments WHERE provider = $1 AND provider_payment_id = $2 AND status = 'paid'",
      [provider, refundOf],
    )
  ).rows[0];
  if (!original) return false;
  let amount = payment.amount;
  if (payment.cumulative) {
    // The provider sent the total refunded so far: keep only what is new.
    const earlier = await db.query<{ total: string }>(
      "SELECT COALESCE(SUM(amount), 0)::text AS total FROM billing_payments WHERE provider = $1 AND refund_of = $2 AND status = 'refunded'",
      [provider, refundOf],
    );
    amount -= Number(earlier.rows[0]?.total ?? 0);
    if (amount <= 0) return false;
  }
  const inserted = await db.query(
    `INSERT INTO billing_payments (provider, provider_payment_id, user_id, provider_subscription_id, amount, currency, status, occurred_at, refund_of)
     VALUES ($1, $2, $3, $4, $5, $6, 'refunded', $7, $8)
     ON CONFLICT (provider, provider_payment_id, status) DO NOTHING`,
    [provider, payment.paymentId, original.user_id, original.provider_subscription_id, amount, original.currency, payment.occurredAt ?? new Date(), refundOf],
  );
  return (inserted.rowCount ?? 0) > 0;
}

/**
 * Records a webhook event and applies its effect in one transaction, so a
 * failure is retried by the provider and a repeat changes nothing.
 *
 * The user is found, in order, from the id we put on the checkout, from a
 * subscription we already know, or from the email address on the account.
 * Events for anyone else are recorded and ignored.
 */
export async function applyBillingEvent(
  provider: Provider,
  event: ParsedBillingEvent,
  client?: Db,
): Promise<ApplyResult> {
  const owned = client ?? (await getPool().connect());
  try {
    await owned.query("BEGIN");
    const recorded = await owned.query(
      `INSERT INTO billing_events (provider, event_id, event_type)
       VALUES ($1, $2, $3)
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING event_id`,
      [provider, event.eventId, event.type],
    );
    if ((recorded.rowCount ?? 0) === 0) {
      await owned.query("COMMIT");
      return "duplicate";
    }
    const paymentRecorded = event.payment ? await recordPayment(owned, provider, event.payment) : false;
    const subscription = event.subscription;
    if (!subscription) {
      await owned.query("COMMIT");
      return paymentRecorded ? "applied" : "ignored";
    }

    let userId: string | null = null;
    if (subscription.userId && UUID.test(subscription.userId)) {
      const found = await owned.query<{ id: string }>("SELECT id FROM auth_users WHERE id = $1", [subscription.userId]);
      userId = found.rows[0]?.id ?? null;
    }
    if (!userId) {
      const known = await owned.query<{ user_id: string }>(
        "SELECT user_id FROM billing_subscriptions WHERE provider = $1 AND provider_subscription_id = $2",
        [provider, subscription.subscriptionId],
      );
      userId = known.rows[0]?.user_id ?? null;
    }
    if (!userId && subscription.email) {
      const found = await owned.query<{ id: string }>("SELECT id FROM auth_users WHERE email = $1", [subscription.email]);
      userId = found.rows[0]?.id ?? null;
    }
    if (!userId) {
      await owned.query("COMMIT");
      return "ignored";
    }

    await owned.query(
      `INSERT INTO billing_subscriptions
         (user_id, provider, provider_customer_id, provider_subscription_id, status,
          current_period_end, cancel_at_period_end, provider_data, last_event_at,
          price_amount, currency, billing_interval, plan, quantity)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (provider, provider_subscription_id) DO UPDATE SET
         provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, billing_subscriptions.provider_customer_id),
         price_amount = COALESCE(EXCLUDED.price_amount, billing_subscriptions.price_amount),
         currency = COALESCE(EXCLUDED.currency, billing_subscriptions.currency),
         billing_interval = COALESCE(EXCLUDED.billing_interval, billing_subscriptions.billing_interval),
         quantity = EXCLUDED.quantity,
         status = EXCLUDED.status,
         current_period_end = COALESCE(EXCLUDED.current_period_end, billing_subscriptions.current_period_end),
         cancel_at_period_end = EXCLUDED.cancel_at_period_end,
         provider_data = billing_subscriptions.provider_data || EXCLUDED.provider_data,
         last_event_at = EXCLUDED.last_event_at,
         updated_at = now()
       WHERE billing_subscriptions.last_event_at IS NULL
          OR EXCLUDED.last_event_at >= billing_subscriptions.last_event_at`,
      [
        userId,
        provider,
        subscription.customerId,
        subscription.subscriptionId,
        subscription.status,
        subscription.currentPeriodEnd,
        subscription.cancelAtPeriodEnd,
        JSON.stringify(subscription.providerData),
        event.occurredAt ?? new Date(),
        subscription.price?.amount ?? null,
        subscription.price?.currency ?? null,
        subscription.price?.interval ?? null,
        subscription.kind === "seats" ? "seats" : "pro",
        subscription.kind === "seats" ? Math.min(100, Math.max(1, subscription.quantity ?? 1)) : 1,
      ],
    );
    await owned.query("COMMIT");
    return "applied";
  } catch (error) {
    try {
      await owned.query("ROLLBACK");
    } catch {
      // The connection is already unusable; the original error matters more.
    }
    throw error;
  } finally {
    if (!client) (owned as PoolClient).release();
  }
}

export type SubscriptionSummary = {
  provider: Provider;
  status: SubscriptionStatus;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  entitled: boolean;
};

type SubscriptionRow = {
  provider: Provider;
  status: SubscriptionStatus;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
};

/** The user's subscription to show: an entitled one if there is one, else the latest. */
export async function getSubscriptionSummary(
  userId: string,
  db: Db = getPool(),
  now: Date = new Date(),
): Promise<SubscriptionSummary | null> {
  const result = await db.query<SubscriptionRow>(
    `SELECT provider, status, current_period_end, cancel_at_period_end
     FROM billing_subscriptions WHERE user_id = $1 AND plan = 'pro'
     ORDER BY updated_at DESC LIMIT 10`,
    [userId],
  );
  const summaries = result.rows.map((row) => ({
    provider: row.provider,
    status: row.status,
    currentPeriodEnd: row.current_period_end?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancel_at_period_end,
    entitled: isEntitled({ status: row.status, currentPeriodEnd: row.current_period_end }, now),
  }));
  return summaries.find((summary) => summary.entitled) ?? summaries[0] ?? null;
}

export async function getStripeCustomerId(userId: string, db: Db = getPool()) {
  const result = await db.query<{ provider_customer_id: string }>(
    `SELECT provider_customer_id FROM billing_subscriptions
     WHERE user_id = $1 AND provider = 'stripe' AND provider_customer_id IS NOT NULL
     ORDER BY updated_at DESC LIMIT 1`,
    [userId],
  );
  return result.rows[0]?.provider_customer_id ?? null;
}

/** The Paystack subscription that can be cancelled, with the token Paystack needs for it. */
export async function getCancellablePaystackSubscription(userId: string, db: Db = getPool(), plan: "pro" | "seats" = "pro") {
  const result = await db.query<{ provider_subscription_id: string; provider_data: { emailToken?: string } }>(
    `SELECT s.provider_subscription_id, s.provider_data
     FROM billing_subscriptions s
     WHERE s.user_id = $1 AND s.provider = 'paystack' AND s.plan = $2 AND ${ENTITLED_SQL}
       AND s.cancel_at_period_end = false
     ORDER BY s.updated_at DESC LIMIT 1`,
    [userId, plan],
  );
  const row = result.rows[0];
  if (!row?.provider_data?.emailToken) return null;
  return { subscriptionCode: row.provider_subscription_id, emailToken: row.provider_data.emailToken };
}

/** Whether the user already has paid access through a subscription (not a hand-granted plan). */
export async function hasEntitledSubscription(userId: string, db: Db = getPool()) {
  const result = await db.query(
    `SELECT 1 FROM billing_subscriptions s WHERE s.user_id = $1 AND ${PRO_ENTITLED_SQL} LIMIT 1`,
    [userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/** A user's own payments and refunds (failed attempts included), newest first. */
export async function listMyPayments(userId: string, db: Db = getPool()) {
  const result = await db
    .query<{ id: string; provider: string; amount: string; currency: string; status: "paid" | "failed" | "refunded"; occurred_at: Date }>(
      "SELECT id, provider, amount::text, currency, status, occurred_at FROM billing_payments WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 100",
      [userId],
    )
    .catch((error: { code?: string }) => {
      // Before migration 028 there is no ledger yet.
      if (error.code === "42P01") return { rows: [] };
      throw error;
    });
  return result.rows.map((row) => ({ id: row.id, provider: row.provider, amount: Number(row.amount), currency: row.currency, status: row.status, occurredAt: row.occurred_at.toISOString() }));
}

/** Seats the user has bought and is still entitled to (a seat subscription is its own subscription). */
export async function purchasedSeats(userId: string, db: Db = getPool()) {
  try {
    const result = await db.query<{ seats: string | null }>(
      `SELECT SUM(s.quantity)::text AS seats FROM billing_subscriptions AS s WHERE s.user_id = $1 AND s.plan = 'seats' AND ${ENTITLED_SQL}`,
      [userId],
    );
    return Number(result.rows[0]?.seats ?? 0);
  } catch (error) {
    // Billing is off, or its tables are not there yet: nothing is bought.
    if ((error as { code?: string }).code === "42P01" || (error as { code?: string }).code === "42703") return 0;
    throw error;
  }
}

/** Which providers the user's current seat subscriptions are with (so the panel offers the right way to change or stop them). */
export async function seatProviders(userId: string, db: Db = getPool()) {
  try {
    const result = await db.query<{ provider: string }>(
      `SELECT DISTINCT s.provider FROM billing_subscriptions AS s WHERE s.user_id = $1 AND s.plan = 'seats' AND ${ENTITLED_SQL}`,
      [userId],
    );
    return result.rows.map((row) => row.provider);
  } catch (error) {
    if ((error as { code?: string }).code === "42P01" || (error as { code?: string }).code === "42703") return [];
    throw error;
  }
}
