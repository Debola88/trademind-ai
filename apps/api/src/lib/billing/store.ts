import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { ENTITLED_SQL, isEntitled } from "./entitlement";
import type { ParsedBillingEvent, Provider, SubscriptionStatus } from "./types";

type Db = Pick<PoolClient, "query">;

export type ApplyResult = "applied" | "duplicate" | "ignored";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const subscription = event.subscription;
    if (!subscription) {
      await owned.query("COMMIT");
      return "ignored";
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
          current_period_end, cancel_at_period_end, provider_data, last_event_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       ON CONFLICT (provider, provider_subscription_id) DO UPDATE SET
         provider_customer_id = COALESCE(EXCLUDED.provider_customer_id, billing_subscriptions.provider_customer_id),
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
     FROM billing_subscriptions WHERE user_id = $1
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
export async function getCancellablePaystackSubscription(userId: string, db: Db = getPool()) {
  const result = await db.query<{ provider_subscription_id: string; provider_data: { emailToken?: string } }>(
    `SELECT s.provider_subscription_id, s.provider_data
     FROM billing_subscriptions s
     WHERE s.user_id = $1 AND s.provider = 'paystack' AND ${ENTITLED_SQL}
       AND s.cancel_at_period_end = false
     ORDER BY s.updated_at DESC LIMIT 1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row?.provider_data?.emailToken) return null;
  return { subscriptionCode: row.provider_subscription_id, emailToken: row.provider_data.emailToken };
}

/** Whether the user already has paid access through a subscription (not a hand-granted plan). */
export async function hasEntitledSubscription(userId: string, db: Db = getPool()) {
  const result = await db.query(
    `SELECT 1 FROM billing_subscriptions s WHERE s.user_id = $1 AND ${ENTITLED_SQL} LIMIT 1`,
    [userId],
  );
  return (result.rowCount ?? 0) > 0;
}
