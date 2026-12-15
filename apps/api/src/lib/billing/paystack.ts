import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { BillingInterval, NormalizedPayment, NormalizedSubscription, ParsedBillingEvent, SubscriptionStatus } from "./types";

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

const PAYSTACK_INTERVALS: Record<string, BillingInterval> = {
  weekly: "week",
  monthly: "month",
  quarterly: "quarter",
  biannually: "half_year",
  annually: "year",
};

/** A plan's renewal price: Paystack amounts are already in the smallest unit (kobo). */
function paystackPrice(plan: Record<string, unknown> | null): NormalizedSubscription["price"] {
  if (!plan || typeof plan.amount !== "number") return null;
  const interval = PAYSTACK_INTERVALS[String(plan.interval)];
  if (!interval) return null;
  const currency = typeof plan.currency === "string" ? plan.currency.toUpperCase() : "NGN";
  return { amount: plan.amount, currency, interval };
}

/**
 * A successful charge, a failed subscription invoice, or a refund, as a ledger
 * entry. Only charges for our Pro plan count (a charge with no plan is ignored).
 */
/**
 * Seats are bought on a Paystack plan made for that number of seats ("CorraTrade team seats x3", priced at three
 * times one seat): a plan's price is fixed, so a plan per count is what makes renewals charge for all of them.
 */
export const SEAT_PLAN_NAME = /^CorraTrade team seats x(\d{1,3})$/;
export const seatPlanName = (seats: number) => `CorraTrade team seats x${seats}`;
function seatCountOf(plan: Record<string, unknown> | null): number | null {
  const match = typeof plan?.name === "string" ? SEAT_PLAN_NAME.exec(plan.name) : null;
  return match ? Math.min(100, Math.max(1, Number(match[1]))) : null;
}

function paystackPayment(type: string, data: Record<string, unknown>, planCodes: string[]): NormalizedPayment | null {
  const customer = isObject(data.customer) ? data.customer : null;
  const email = typeof customer?.email === "string" ? customer.email.trim().toLowerCase() : null;
  const customerId = typeof customer?.customer_code === "string" ? customer.customer_code : null;
  const currency = typeof data.currency === "string" ? data.currency.toUpperCase() : "NGN";
  if (type === "refund.processed") {
    const reference = typeof data.transaction_reference === "string" ? data.transaction_reference : null;
    if (!reference || typeof data.amount !== "number") return null;
    // Keyed by the refund itself, so two partial refunds of one charge are both kept.
    const refundId = typeof data.id === "number" || typeof data.id === "string" ? String(data.id) : `${reference}:${data.amount}`;
    return { paymentId: `refund:${refundId}`, refundOf: reference, subscriptionId: null, customerId, userId: null, email, amount: data.amount, currency, status: "refunded", occurredAt: parseDate(data.updated_at ?? data.created_at) };
  }
  const plan = isObject(data.plan) ? data.plan : isObject(data.subscription) && isObject(data.subscription.plan) ? data.subscription.plan : null;
  const planOf = typeof plan?.plan_code === "string" ? plan.plan_code : typeof data.plan === "string" ? data.plan : null;
  const seatPurchase = seatCountOf(plan) !== null || (isObject(data.metadata) && data.metadata.kind === "seats");
  if (!seatPurchase && (!planOf || !planCodes.includes(planOf))) return null;
  const subscription = isObject(data.subscription) ? data.subscription : null;
  const subscriptionId = typeof subscription?.subscription_code === "string" ? subscription.subscription_code : null;
  if (type === "charge.success") {
    if (typeof data.reference !== "string" || typeof data.amount !== "number") return null;
    return { paymentId: data.reference, subscriptionId, customerId, userId: null, email, amount: data.amount, currency, status: "paid", occurredAt: parseDate(data.paid_at ?? data.paidAt) };
  }
  // invoice.payment_failed
  const code = typeof data.invoice_code === "string" ? data.invoice_code : null;
  if (!code || typeof data.amount !== "number") return null;
  return { paymentId: code, subscriptionId, customerId, userId: null, email, amount: data.amount, currency, status: "failed", occurredAt: parseDate(data.created_at ?? data.createdAt) };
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
export function parsePaystackEvent(rawBody: string, planCode: string | string[]): ParsedBillingEvent | null {
  // Monthly and annual Pro are separate Paystack plans; both are ours.
  const planCodes = Array.isArray(planCode) ? planCode : [planCode];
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

  // Money moving: kept in the payments ledger.
  if (type === "charge.success" || type === "invoice.payment_failed" || type === "refund.processed") {
    parsed.payment = paystackPayment(type, data, planCodes);
  }

  const isSubscriptionEvent = SUBSCRIPTION_EVENTS.includes(type);
  const isInvoiceEvent = INVOICE_EVENTS.includes(type);
  if (!isSubscriptionEvent && !isInvoiceEvent) return parsed;

  // Subscription events describe the subscription itself; invoice events nest it.
  const subscription = isSubscriptionEvent ? data : isObject(data.subscription) ? data.subscription : null;
  if (!subscription || typeof subscription.subscription_code !== "string") return parsed;

  const plan = isObject(subscription.plan) ? subscription.plan : isObject(data.plan) ? data.plan : null;
  const seatCount = seatCountOf(plan);
  if (isSubscriptionEvent && seatCount === null && !(typeof plan?.plan_code === "string" && planCodes.includes(plan.plan_code))) return parsed;
  if (seatCount === null && plan && typeof plan.plan_code === "string" && !planCodes.includes(plan.plan_code)) return parsed;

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
  const isSeats = seatCount !== null;
  const quantity = seatCount ?? 1;
  const price = paystackPrice(plan);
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
    kind: isSeats ? "seats" : "pro",
    quantity,
    price,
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
    /** Team seats: marks the payment as a seat purchase (the plan itself carries the number of seats). */
    seats?: number;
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
      metadata: { user_id: options.userId, ...(options.seats ? { kind: "seats" } : {}) },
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

/**
 * The Paystack plan for `seats` seats, created the first time that number is bought. Looks for an existing one
 * of the same name and price so a count is never created twice.
 */
export async function ensurePaystackSeatPlan(
  options: { secretKey: string; seats: number; unitAmount: number },
  fetchImpl: typeof fetch = fetch,
): Promise<{ planCode: string; amount: number }> {
  const amount = options.unitAmount * options.seats;
  const name = seatPlanName(options.seats);
  const listed = await fetchImpl(`${API}/plan?interval=monthly&amount=${amount}&perPage=100`, {
    headers: { Authorization: `Bearer ${options.secretKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body: unknown = await listed.json().catch(() => null);
  if (listed.ok && isObject(body) && Array.isArray(body.data)) {
    const found = body.data.find((plan) => isObject(plan) && plan.name === name && plan.amount === amount && typeof plan.plan_code === "string");
    if (found && isObject(found)) return { planCode: found.plan_code as string, amount };
  }
  const created = await paystackPost("/plan", options.secretKey, { name, amount, interval: "monthly" }, "create the seats plan", fetchImpl);
  const plan = isObject(created.data) ? created.data : null;
  if (!plan || typeof plan.plan_code !== "string") throw new Error("Paystack did not return a plan.");
  return { planCode: plan.plan_code, amount };
}
