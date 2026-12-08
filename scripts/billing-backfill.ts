// npx tsx scripts/billing-backfill.ts [--apply]
//
// Copies past payments from Stripe and Paystack into the payments ledger
// (billing_payments), for payments made before the ledger existed. Without
// --apply it only reads from the providers and prints what it would add.
// Safe to run again: each payment is stored once.
//
// Uses STRIPE_SECRET_KEY, PAYSTACK_SECRET_KEY and PAYSTACK_PLAN_PRO from the
// environment, and DATABASE_URL for --apply.

import pg from "pg";
import { loadEnvironment } from "../apps/api/src/load-env.ts";
import { applyBillingEvent } from "../apps/api/src/lib/billing/store.ts";
import type { NormalizedPayment, Provider } from "../apps/api/src/lib/billing/types.ts";

const apply = process.argv.includes("--apply");
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

async function getJson(url: string, key: string) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${new URL(url).host} answered HTTP ${response.status}.`);
  return (await response.json()) as Record<string, unknown>;
}

async function stripePayments(key: string): Promise<NormalizedPayment[]> {
  const found: NormalizedPayment[] = [];
  let after: string | null = null;
  for (let page = 0; page < 100; page += 1) {
    const params = new URLSearchParams({ status: "paid", limit: "100" });
    if (after) params.set("starting_after", after);
    const body = await getJson(`https://api.stripe.com/v1/invoices?${params}`, key);
    const data = Array.isArray(body.data) ? body.data.filter(isObject) : [];
    for (const invoice of data) {
      if (typeof invoice.id !== "string" || typeof invoice.amount_paid !== "number" || typeof invoice.currency !== "string") continue;
      const transitions = isObject(invoice.status_transitions) ? invoice.status_transitions : {};
      const paidAt = typeof transitions.paid_at === "number" ? new Date(transitions.paid_at * 1000) : null;
      const parent = isObject(invoice.parent) && isObject(invoice.parent.subscription_details) ? invoice.parent.subscription_details : null;
      found.push({
        paymentId: invoice.id,
        subscriptionId: typeof invoice.subscription === "string" ? invoice.subscription : typeof parent?.subscription === "string" ? parent.subscription : null,
        customerId: typeof invoice.customer === "string" ? invoice.customer : null,
        userId: null,
        email: typeof invoice.customer_email === "string" ? invoice.customer_email.toLowerCase() : null,
        amount: invoice.amount_paid,
        currency: invoice.currency.toUpperCase(),
        status: "paid",
        occurredAt: paidAt,
      });
    }
    if (body.has_more !== true || data.length === 0) break;
    after = String(data.at(-1)!.id);
  }
  return found;
}

async function paystackPayments(key: string, planCode: string): Promise<NormalizedPayment[]> {
  const found: NormalizedPayment[] = [];
  for (let page = 1; page <= 200; page += 1) {
    const body = await getJson(`https://api.paystack.co/transaction?status=success&perPage=100&page=${page}`, key);
    const data = Array.isArray(body.data) ? body.data.filter(isObject) : [];
    for (const charge of data) {
      const plan = isObject(charge.plan) ? charge.plan : null;
      const code = typeof plan?.plan_code === "string" ? plan.plan_code : typeof charge.plan === "string" ? charge.plan : null;
      if (code !== planCode || typeof charge.reference !== "string" || typeof charge.amount !== "number") continue;
      const customer = isObject(charge.customer) ? charge.customer : null;
      const paidAt = typeof charge.paid_at === "string" ? new Date(charge.paid_at) : typeof charge.paidAt === "string" ? new Date(charge.paidAt) : null;
      found.push({
        paymentId: charge.reference,
        subscriptionId: null,
        customerId: typeof customer?.customer_code === "string" ? customer.customer_code : null,
        userId: null,
        email: typeof customer?.email === "string" ? customer.email.toLowerCase() : null,
        amount: charge.amount,
        currency: typeof charge.currency === "string" ? charge.currency.toUpperCase() : "NGN",
        status: "paid",
        occurredAt: paidAt,
      });
    }
    const meta = isObject(body.meta) ? body.meta : {};
    if (data.length === 0 || (typeof meta.pageCount === "number" && page >= meta.pageCount)) break;
  }
  return found;
}

async function main() {
  await loadEnvironment();
  const batches: Array<{ provider: Provider; payments: NormalizedPayment[] }> = [];
  if (process.env.STRIPE_SECRET_KEY) batches.push({ provider: "stripe", payments: await stripePayments(process.env.STRIPE_SECRET_KEY) });
  else console.log("Stripe: STRIPE_SECRET_KEY is not set, skipped.");
  if (process.env.PAYSTACK_SECRET_KEY && process.env.PAYSTACK_PLAN_PRO) {
    batches.push({ provider: "paystack", payments: await paystackPayments(process.env.PAYSTACK_SECRET_KEY, process.env.PAYSTACK_PLAN_PRO) });
  } else console.log("Paystack: PAYSTACK_SECRET_KEY or PAYSTACK_PLAN_PRO is not set, skipped.");

  for (const { provider, payments } of batches) {
    const totals = new Map<string, number>();
    for (const payment of payments) totals.set(payment.currency, (totals.get(payment.currency) ?? 0) + payment.amount);
    console.log(`${provider}: ${payments.length} paid payments found (${[...totals].map(([currency, amount]) => `${(amount / 100).toFixed(2)} ${currency}`).join(", ") || "none"}).`);
  }
  if (!apply) {
    console.log("\nNothing was written. Run again with --apply to add these to the ledger.");
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  let added = 0;
  try {
    for (const { provider, payments } of batches) {
      for (const payment of payments) {
        // A synthetic event id keeps repeats harmless, like a webhook delivered twice.
        const result = await applyBillingEvent(provider, { eventId: `backfill:${payment.paymentId}`, type: "backfill.payment", occurredAt: payment.occurredAt, subscription: null, payment }, client);
        if (result === "applied") added += 1;
      }
    }
  } finally {
    await client.end();
  }
  console.log(`\nAdded ${added} payments to the ledger.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
