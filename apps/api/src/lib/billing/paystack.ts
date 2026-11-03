import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NormalizedSubscription, ParsedBillingEvent, SubscriptionStatus } from "./types";

const API = "https://api.paystack.co";

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Checks the x-paystack-signature header: the HMAC-SHA512 (hex) of the raw
 * request body, keyed with the account's secret key.
 */
export function verifyPaystackSignature(rawBody: string, header: string | null, secretKey: string): boolean {
  if (!header || !secretKey || !/^[0-9a-f]{128}$/i.test(header)) return false;
  const expected = createHmac("sha512", secretKey).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(header, "hex"));
}

/** Paystack events carry no id, so a repeated delivery is recognised by its exact body. */
export function paystackEventId(rawBody: string) {
  return `body-${createHash("sha256").update(rawBody).digest("hex")}`;
}

function normalizeStatus(status: unknown): { status: SubscriptionStatus; cancelAtPeriodEnd: boolean } {
  switch (status) {
    case "active":
      return { status: "active", cancelAtPeriodEnd: false };
    // The customer cancelled but has paid until the next payment date.
    case "non-renewing":
      return { status: "active", cancelAtPeriodEnd: true };
    case "attention":
      return { status: "past_due", cancelAtPeriodEnd: false };
    case "cancelled":
    case "canceled":
      return { status: "canceled", cancelAtPeriodEnd: true };
    case "complete":
    case "completed":
      return { status: "expired", cancelAtPeriodEnd: false };
    default:
      return { status: "incomplete", cancelAtPeriodEnd: false };
  }
}

const SUBSCRIPTION_EVENTS = ["subscription.create", "subscription.disable", "subscription.not_renew"];
const INVOICE_EVENTS = ["invoice.payment_failed", "invoice.update"];

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * Turns a Paystack webhook into the app's common shape. Only subscriptions to
 * `planCode` (the Pro plan) are ours; subscription events for other plans carry
 * no subscription.
 */
export function parsePaystackEvent(rawBody: string, planCode: string): ParsedBillingEvent | null {
  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!isObject(event) || typeof event.event !== "string") return null;
  const type = event.event;
  const parsed: ParsedBillingEvent = { eventId: paystackEventId(rawBody), type, occurredAt: null, subscription: null };
  const data = isObject(event.data) ? event.data : null;
  if (!data) return parsed;

  const isSubscriptionEvent = SUBSCRIPTION_EVENTS.includes(type);
  const isInvoiceEvent = INVOICE_EVENTS.includes(type);
  if (!isSubscriptionEvent && !isInvoiceEvent) return parsed;

  // Subscription events describe the subscription itself; invoice events nest it.
  const subscription = isSubscriptionEvent ? data : isObject(data.subscription) ? data.subscription : null;
  if (!subscription || typeof subscription.subscription_code !== "string") return parsed;

  const plan = isObject(subscription.plan) ? subscription.plan : isObject(data.plan) ? data.plan : null;
  if (isSubscriptionEvent && plan?.plan_code !== planCode) return parsed;
  if (plan && typeof plan.plan_code === "string" && plan.plan_code !== planCode) return parsed;

  const customer = isObject(subscription.customer) ? subscription.customer : isObject(data.customer) ? data.customer : null;
  const email = typeof customer?.email === "string" ? customer.email.trim().toLowerCase() : null;

  let { status, cancelAtPeriodEnd } = normalizeStatus(subscription.status);
  if (type === "subscription.create") ({ status, cancelAtPeriodEnd } = { status: "active", cancelAtPeriodEnd: false });
  if (type === "subscription.not_renew") ({ status, cancelAtPeriodEnd } = { status: "active", cancelAtPeriodEnd: true });
  if (type === "subscription.disable") ({ status, cancelAtPeriodEnd } = { status: "canceled", cancelAtPeriodEnd: true });
  if (type === "invoice.payment_failed") ({ status, cancelAtPeriodEnd } = { status: "past_due", cancelAtPeriodEnd: false });
  // A paid invoice means the subscription is current again.
  if (type === "invoice.update" && data.paid === true && status === "past_due") status = "active";

  const emailToken = typeof subscription.email_token === "string" ? subscription.email_token : null;
  parsed.subscription = {
    provider: "paystack",
    subscriptionId: subscription.subscription_code,
    customerId: typeof customer?.customer_code === "string" ? customer.customer_code : null,
    userId: null,
    email,
    status,
    currentPeriodEnd: parseDate(subscription.next_payment_date),
    cancelAtPeriodEnd,
    providerData: emailToken ? { emailToken } : {},
  } satisfies NormalizedSubscription;
  return parsed;
}

async function paystackPost(
  path: string,
  secretKey: string,
  body: Record<string, unknown>,
  action: string,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok || !isObject(result) || result.status !== true) {
    // The provider's message can echo account details, so only the status is reported.
    throw new Error(`Paystack could not ${action} (HTTP ${response.status}).`);
  }
  return result;
}

export async function initializePaystackCheckout(
  options: {
    secretKey: string;
    planCode: string;
    /** The plan's price in the smallest currency unit (for NGN, kobo). */
    amount: number;
    userId: string;
    email: string;
    callbackUrl: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ url: string; reference: string }> {
  const result = await paystackPost(
    "/transaction/initialize",
    options.secretKey,
    {
      email: options.email,
      amount: options.amount,
      plan: options.planCode,
      callback_url: options.callbackUrl,
      metadata: { user_id: options.userId },
    },
    "start checkout",
    fetchImpl,
  );
  const data = isObject(result.data) ? result.data : null;
  if (!data || typeof data.authorization_url !== "string" || typeof data.reference !== "string") {
    throw new Error("Paystack did not return a checkout address.");
  }
  return { url: data.authorization_url, reference: data.reference };
}

/** Stops future charges. The customer keeps access until the period they paid for ends. */
export async function disablePaystackSubscription(
  options: { secretKey: string; subscriptionCode: string; emailToken: string },
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await paystackPost(
    "/subscription/disable",
    options.secretKey,
    { code: options.subscriptionCode, token: options.emailToken },
    "cancel the subscription",
    fetchImpl,
  );
}
