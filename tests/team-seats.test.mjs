import assert from "node:assert/strict";
import test from "node:test";
import { billingConfig } from "../apps/api/src/lib/billing/config.ts";
import { parsePaystackEvent } from "../apps/api/src/lib/billing/paystack.ts";
import { createStripeCheckout, parseStripeEvent } from "../apps/api/src/lib/billing/stripe.ts";
import { PRO_ENTITLED_SQL, ENTITLED_SQL, paidSubscriptionSql } from "../apps/api/src/lib/billing/entitlement.ts";
import { livePlanSql } from "../apps/api/src/lib/auth.ts";
import { checkoutFlow } from "../apps/web/src/lib/server/billing-flows.ts";

const SEAT_PLAN = "PLN_seat";
const stripeEvent = (metadata, quantity) => ({
  id: "evt_1",
  type: "customer.subscription.created",
  created: 1_800_000_000,
  data: { object: { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata, items: { data: [{ quantity, current_period_end: 1_802_000_000, price: { unit_amount: 1200, currency: "usd", recurring: { interval: "month", interval_count: 1 } } }] } } },
});

test("a Stripe seats subscription is told apart from Pro and carries its quantity and price", () => {
  const seats = parseStripeEvent(stripeEvent({ user_id: "11111111-1111-1111-1111-111111111111", kind: "seats" }, 3)).subscription;
  assert.deepEqual([seats.kind, seats.quantity, seats.price.amount], ["seats", 3, 3600]);
  const pro = parseStripeEvent(stripeEvent({ user_id: "11111111-1111-1111-1111-111111111111" }, 1)).subscription;
  assert.deepEqual([pro.kind, pro.quantity], ["pro", 1]);
  assert.equal(parseStripeEvent(stripeEvent({ kind: "seats" }, 500)).subscription.quantity, 100, "capped");
});

test("Stripe checkout for seats sends the quantity and marks the subscription as seats", async () => {
  let sent = "";
  await createStripeCheckout({ secretKey: "sk", priceId: "price_seat", seats: 2, userId: "11111111-1111-1111-1111-111111111111", email: "a@b.co", successUrl: "https://x/ok", cancelUrl: "https://x/no" }, async (_url, init) => {
    sent = String(init.body);
    return new Response(JSON.stringify({ url: "https://pay" }), { status: 200 });
  });
  const params = new URLSearchParams(sent);
  assert.equal(params.get("line_items[0][quantity]"), "2");
  assert.equal(params.get("subscription_data[metadata][kind]"), "seats");
  assert.equal(params.get("line_items[0][price]"), "price_seat");
});

const paystackSub = (planCode, amount, extra = {}) =>
  JSON.stringify({ event: "subscription.create", data: { subscription_code: "SUB_s", status: "active", amount, next_payment_date: "2027-01-01T00:00:00.000Z", email_token: "tok", customer: { email: "o@x.co", customer_code: "CUS_1" }, plan: { plan_code: planCode, amount: 500000, interval: "monthly", currency: "NGN" }, ...extra } });

test("a Paystack seats subscription: plan decides the kind, charged total decides the quantity", () => {
  const seats = parsePaystackEvent(paystackSub(SEAT_PLAN, 1_500_000), ["PLN_pro"], SEAT_PLAN).subscription;
  assert.deepEqual([seats.kind, seats.quantity, seats.price.amount], ["seats", 3, 1_500_000]);
  const explicit = parsePaystackEvent(paystackSub(SEAT_PLAN, 500000, { quantity: 4 }), ["PLN_pro"], SEAT_PLAN).subscription;
  assert.equal(explicit.quantity, 4);
  const pro = parsePaystackEvent(paystackSub("PLN_pro", 500000), ["PLN_pro"], SEAT_PLAN).subscription;
  assert.deepEqual([pro.kind, pro.quantity], ["pro", 1]);
  assert.equal(parsePaystackEvent(paystackSub(SEAT_PLAN, 500000), ["PLN_pro"]).subscription, null, "an unknown plan is ignored without the seat plan");
});

test("seat prices come from the environment and need all their parts", () => {
  const keep = { ...process.env };
  Object.assign(process.env, { NEXT_PUBLIC_BILLING_ENABLED: "true", STRIPE_SECRET_KEY: "sk", STRIPE_PRICE_PRO: "p", STRIPE_WEBHOOK_SECRET: "w", STRIPE_PRICE_SEAT: "price_seat", PAYSTACK_SECRET_KEY: "ps", PAYSTACK_PLAN_PRO: "PLN_pro", PAYSTACK_PRO_AMOUNT: "500000", PAYSTACK_PLAN_SEAT: SEAT_PLAN, PAYSTACK_SEAT_AMOUNT: "x" });
  try {
    const config = billingConfig();
    assert.equal(config.stripe.seatPriceId, "price_seat");
    assert.equal(config.paystack.seatPlanCode, undefined, "a bad amount leaves seats off");
    process.env.PAYSTACK_SEAT_AMOUNT = "150000";
    assert.deepEqual([billingConfig().paystack.seatPlanCode, billingConfig().paystack.seatAmount], [SEAT_PLAN, 150000]);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in keep)) delete process.env[key];
    Object.assign(process.env, keep);
  }
});

test("a seat purchase is entitled but never counts as Pro", () => {
  assert.match(PRO_ENTITLED_SQL, /s\.plan = 'pro'/);
  assert.match(paidSubscriptionSql("u.id"), /s\.plan = 'pro'/);
  for (const billingOn of [true, false]) {
    const sql = livePlanSql(billingOn);
    assert.doesNotMatch(sql, new RegExp(`user_id = users\\.id AND ${ENTITLED_SQL.slice(0, 12).replace(/[()]/g, "\\$&")}`));
  }
  assert.match(livePlanSql(true), /s\.user_id = users\.id AND \(s\.plan = 'pro'/);
  assert.match(livePlanSql(true), /NOT tm\.over_limit/);
  assert.doesNotMatch(livePlanSql(true, { includeTeam: false }), /team_members/);
});

function seatDeps(overrides = {}) {
  const log = { checkouts: [], attempts: 0 };
  return {
    log,
    deps: {
      config: () => ({ stripe: { secretKey: "sk", priceId: "p", seatPriceId: "price_seat", webhookSecret: "w" }, paystack: { secretKey: "ps", planCode: "PLN_pro", amount: 500000, seatPlanCode: SEAT_PLAN, seatAmount: 150000 } }),
      siteUrl: () => "https://app.test",
      getStripeCustomerId: async () => "cus_9",
      getCancellablePaystackSubscription: async () => null,
      createStripeCheckout: async (options) => (log.checkouts.push({ provider: "stripe", options }), { url: "https://pay.stripe" }),
      createStripePortal: async () => ({ url: "x" }),
      initializePaystackCheckout: async (options) => (log.checkouts.push({ provider: "paystack", options }), { url: "https://pay.paystack", reference: "r" }),
      disablePaystackSubscription: async () => {},
      isTeamMember: async () => false,
      recordAttempt: async () => ++log.attempts,
      logError: () => {},
      ...overrides,
    },
  };
}
const proUser = { id: "11111111-1111-1111-1111-111111111111", email: "o@x.co", plan: "pro" };

test("buying seats: who may, how many, and which price", async () => {
  const { deps, log } = seatDeps();
  assert.equal((await checkoutFlow({ ...proUser, plan: "free" }, { provider: "stripe", kind: "seats", seats: 2 }, deps)).status, 403);
  for (const seats of [0, 21, 1.5, "2", undefined]) assert.equal((await checkoutFlow(proUser, { provider: "stripe", kind: "seats", seats }, deps)).status, 400);
  assert.equal((await checkoutFlow(proUser, { provider: "stripe", kind: "seats", seats: 2 }, seatDeps({ isTeamMember: async () => true }).deps)).status, 409);

  const stripe = await checkoutFlow(proUser, { provider: "stripe", kind: "seats", seats: 2 }, deps);
  assert.equal(stripe.status, 200);
  assert.deepEqual([log.checkouts[0].options.priceId, log.checkouts[0].options.seats, log.checkouts[0].options.customerId], ["price_seat", 2, "cus_9"]);
  assert.match(log.checkouts[0].options.successUrl, /\/settings\?seats=success/);

  const paystack = await checkoutFlow(proUser, { provider: "paystack", kind: "seats", seats: 3 }, deps);
  assert.equal(paystack.status, 200);
  assert.deepEqual([log.checkouts[1].options.planCode, log.checkouts[1].options.amount, log.checkouts[1].options.seats], [SEAT_PLAN, 150000, 3]);

  const none = seatDeps({ config: () => ({ stripe: { secretKey: "sk", priceId: "p", webhookSecret: "w" }, paystack: null }) });
  assert.equal((await checkoutFlow(proUser, { provider: "stripe", kind: "seats", seats: 1 }, none.deps)).status, 503);
});

test("a seats request never falls through to a Pro checkout", async () => {
  const { deps, log } = seatDeps();
  await checkoutFlow({ ...proUser, plan: "free" }, { provider: "stripe", kind: "seats", seats: 1 }, deps);
  assert.equal(log.checkouts.length, 0);
});

test("a member whose Pro is only the team's can still buy Pro of their own", async () => {
  const { deps, log } = seatDeps({ proOnlyThroughTeam: async () => true });
  assert.equal((await checkoutFlow(proUser, { provider: "stripe" }, deps)).status, 200);
  assert.equal(log.checkouts.length, 1);
  const own = seatDeps({ proOnlyThroughTeam: async () => false });
  assert.equal((await checkoutFlow(proUser, { provider: "stripe" }, own.deps)).status, 409);
});

test("Paystack seats are sent at the price of one seat, with the quantity separate", async () => {
  const { initializePaystackCheckout } = await import("../apps/api/src/lib/billing/paystack.ts");
  let sent;
  await initializePaystackCheckout({ secretKey: "k", planCode: SEAT_PLAN, amount: 150000, seats: 3, userId: "u", email: "a@b.co", callbackUrl: "https://x" }, async (_url, init) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ status: true, data: { authorization_url: "https://p", reference: "r" } }), { status: 200 });
  });
  assert.deepEqual([sent.amount, sent.quantity, sent.metadata.kind], [150000, 3, "seats"]);
});
