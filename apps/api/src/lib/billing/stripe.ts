import { createHmac, timingSafeEqual } from "node:crypto";
import type { NormalizedSubscription, ParsedBillingEvent, SubscriptionStatus } from "./types";

// Stripe over plain HTTPS: no SDK is needed for what we use (Checkout, the
// customer portal and webhooks).

const API = "https://api.stripe.com/v1";
const DEFAULT_TOLERANCE_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Checks the Stripe-Signature header: "t=<unix seconds>,v1=<hmac>[,v1=...]".
 * The signed text is "<t>.<raw body>" with the endpoint's signing secret.
 * Old timestamps are refused so a captured delivery cannot be replayed later.
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowMs: number = Date.now(),
  toleranceSeconds: number = DEFAULT_TOLERANCE_SECONDS,
): boolean {
  if (!header || !secret) return false;
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=", 2);
    if (key === "t") timestamp = value ?? null;
    else if (key === "v1" && value) signatures.push(value);
  }
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > toleranceSeconds) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  return signatures.some((signature) => {
    if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
    return timingSafeEqual(expected, Buffer.from(signature, "hex"));
  });
}

export function normalizeStripeStatus(status: unknown): SubscriptionStatus {
  switch (status) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "incomplete":
      return "incomplete";
    // canceled: Stripe has ended it, so there is no paid time left to honour.
    // unpaid / incomplete_expired / paused: no access either.
    default:
      return "expired";
  }
}

const secondsToDate = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000) : null;

/** Turns a Stripe webhook event into the app's common shape. Unknown events carry no subscription. */
export function parseStripeEvent(event: unknown): ParsedBillingEvent | null {
  if (!isObject(event) || typeof event.id !== "string" || typeof event.type !== "string") return null;
  const parsed: ParsedBillingEvent = {
    eventId: event.id,
    type: event.type,
    occurredAt: secondsToDate(event.created),
    subscription: null,
  };
  if (!["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    return parsed;
  }
  const object = isObject(event.data) && isObject(event.data.object) ? event.data.object : null;
  if (!object || typeof object.id !== "string") return parsed;

  // Newer API versions moved the period end onto the subscription's items.
  const items = isObject(object.items) && Array.isArray(object.items.data) ? object.items.data : [];
  const firstItem = isObject(items[0]) ? items[0] : null;
  const periodEnd = secondsToDate(object.current_period_end) ?? secondsToDate(firstItem?.current_period_end);

  const metadata = isObject(object.metadata) ? object.metadata : {};
  const userId = typeof metadata.user_id === "string" && UUID.test(metadata.user_id) ? metadata.user_id : null;
  const deleted = event.type === "customer.subscription.deleted";

  parsed.subscription = {
    provider: "stripe",
    subscriptionId: object.id,
    customerId: typeof object.customer === "string" ? object.customer : null,
    userId,
    email: null,
    status: deleted ? "expired" : normalizeStripeStatus(object.status),
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: object.cancel_at_period_end === true,
    providerData: {},
  } satisfies NormalizedSubscription;
  return parsed;
}

async function stripePost(
  path: string,
  secretKey: string,
  params: URLSearchParams,
  action: string,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isObject(body)) {
    // The response can echo details about the account, so only the status is reported.
    throw new Error(`Stripe could not ${action} (HTTP ${response.status}).`);
  }
  return body;
}

export async function createStripeCheckout(
  options: {
    secretKey: string;
    priceId: string;
    userId: string;
    email: string;
    customerId?: string | null;
    successUrl: string;
    cancelUrl: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ url: string }> {
  const params = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": options.priceId,
    "line_items[0][quantity]": "1",
    success_url: options.successUrl,
    cancel_url: options.cancelUrl,
    client_reference_id: options.userId,
    // Carried onto the subscription so its webhooks can be matched to the user.
    "metadata[user_id]": options.userId,
    "subscription_data[metadata][user_id]": options.userId,
  });
  if (options.customerId) params.set("customer", options.customerId);
  else params.set("customer_email", options.email);
  const session = await stripePost("/checkout/sessions", options.secretKey, params, "start checkout", fetchImpl);
  if (typeof session.url !== "string") throw new Error("Stripe did not return a checkout address.");
  return { url: session.url };
}

export async function createStripePortal(
  options: { secretKey: string; customerId: string; returnUrl: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ url: string }> {
  const params = new URLSearchParams({ customer: options.customerId, return_url: options.returnUrl });
  const session = await stripePost("/billing_portal/sessions", options.secretKey, params, "open the billing portal", fetchImpl);
  if (typeof session.url !== "string") throw new Error("Stripe did not return a portal address.");
  return { url: session.url };
}
