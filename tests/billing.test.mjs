import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { ENTITLED_SQL, GRACE_DAYS, isEntitled } from "../apps/api/src/lib/billing/entitlement.ts";
import {
  disablePaystackSubscription,
  initializePaystackCheckout,
  paystackEventId,
  parsePaystackEvent,
  verifyPaystackSignature,
} from "../apps/api/src/lib/billing/paystack.ts";
import {
  createStripeCheckout,
  createStripePortal,
  normalizeStripeStatus,
  parseStripeEvent,
  verifyStripeSignature,
} from "../apps/api/src/lib/billing/stripe.ts";
import { applyBillingEvent, getSubscriptionSummary } from "../apps/api/src/lib/billing/store.ts";
import { handlePaystackWebhook, handleStripeWebhook } from "../apps/api/src/lib/billing/webhooks.ts";
import { cancelFlow, checkoutFlow, portalFlow } from "../apps/web/src/lib/server/billing-flows.ts";

const USER = "11111111-1111-1111-1111-111111111111";
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-03T12:00:00.000Z");

function fakeDb(handlers = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      for (const [pattern, reply] of handlers) {
        if (pattern.test(sql)) return typeof reply === "function" ? reply(params) : reply;
      }
      return { rows: [], rowCount: 0 };
    },
  };
}
const verbs = (db) => db.calls.map((call) => call.sql.split(" ").slice(0, 2).join(" "));

// ---- entitlement ----

test("entitlement follows the paid period, with a short grace for late renewals", () => {
  const at = (days) => new Date(NOW.getTime() + days * DAY);
  const check = (status, end) => isEntitled({ status, currentPeriodEnd: end }, NOW);

  assert.equal(check("active", at(10)), true);
  assert.equal(check("active", null), true);
  assert.equal(check("active", at(-2)), true, "a renewal that is a day or two late is still honoured");
  assert.equal(check("active", at(-4)), false);
  assert.equal(check("trialing", at(5)), true);
  assert.equal(check("past_due", at(-1)), true);
  assert.equal(check("past_due", at(-4)), false);
  assert.equal(check("past_due", null), false);
  assert.equal(check("canceled", at(3)), true, "a cancelled customer keeps what they paid for");
  assert.equal(check("canceled", at(-0.01)), false);
  assert.equal(check("canceled", null), false);
  assert.equal(check("incomplete", at(30)), false);
  assert.equal(check("expired", at(30)), false);
});

test("the database rule says the same thing as the code", () => {
  assert.equal(GRACE_DAYS, 3);
  assert.match(ENTITLED_SQL, /s\.status IN \('active', 'trialing'\)/);
  assert.match(ENTITLED_SQL, /s\.current_period_end IS NULL OR s\.current_period_end > now\(\) - interval '3 days'/);
  assert.match(ENTITLED_SQL, /s\.status = 'past_due' AND s\.current_period_end > now\(\) - interval '3 days'/);
  assert.match(ENTITLED_SQL, /s\.status = 'canceled' AND s\.current_period_end > now\(\)/);
  assert.doesNotMatch(ENTITLED_SQL, /expired|incomplete/);
});

// ---- Stripe ----

const STRIPE_SECRET = "whsec_test";
const stripeSign = (body, t, secret = STRIPE_SECRET) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("Stripe signatures: genuine passes; tampered, forged, stale and malformed fail", () => {
  const body = '{"id":"evt_1"}';
  const t = Math.floor(NOW.getTime() / 1000);
  const ok = (header, bodyText = body, secret = STRIPE_SECRET) => verifyStripeSignature(bodyText, header, secret, NOW.getTime());

  assert.equal(ok(stripeSign(body, t)), true);
  assert.equal(ok(`${stripeSign(body, t)},v1=${"0".repeat(64)}`), true, "any one matching v1 is enough");
  assert.equal(ok(stripeSign(body, t), '{"id":"evt_2"}'), false, "a changed body");
  assert.equal(ok(stripeSign(body, t, "whsec_other")), false, "the wrong secret");
  assert.equal(ok(stripeSign(body, t - 301)), false, "replayed after the tolerance");
  assert.equal(ok(stripeSign(body, t + 301)), false, "from the future");
  assert.equal(ok(stripeSign(body, t - 299)), true);
  for (const header of [null, "", "garbage", `t=${t}`, `v1=${"a".repeat(64)}`, `t=abc,v1=${"a".repeat(64)}`, `t=${t},v1=short`]) {
    assert.equal(ok(header), false, String(header));
  }
  assert.equal(verifyStripeSignature(body, stripeSign(body, t), "", NOW.getTime()), false);
});

test("Stripe statuses map to ours, and anything unfamiliar gets no access", () => {
  assert.equal(normalizeStripeStatus("active"), "active");
  assert.equal(normalizeStripeStatus("trialing"), "trialing");
  assert.equal(normalizeStripeStatus("past_due"), "past_due");
  assert.equal(normalizeStripeStatus("incomplete"), "incomplete");
  for (const status of ["canceled", "unpaid", "incomplete_expired", "paused", "something-new", undefined]) {
    assert.equal(normalizeStripeStatus(status), "expired", String(status));
  }
});

const stripeEvent = (type, object = {}, extra = {}) => ({
  id: "evt_1",
  type,
  created: 1_800_000_000,
  data: {
    object: {
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      cancel_at_period_end: false,
      current_period_end: 1_802_000_000,
      metadata: { user_id: USER },
      ...object,
    },
  },
  ...extra,
});

test("Stripe subscription events become the common shape", () => {
  const parsed = parseStripeEvent(stripeEvent("customer.subscription.updated", { cancel_at_period_end: true }));
  assert.equal(parsed.eventId, "evt_1");
  assert.deepEqual(parsed.occurredAt, new Date(1_800_000_000_000));
  assert.deepEqual(parsed.subscription, {
    provider: "stripe",
    subscriptionId: "sub_1",
    customerId: "cus_1",
    userId: USER,
    email: null,
    status: "active",
    currentPeriodEnd: new Date(1_802_000_000_000),
    cancelAtPeriodEnd: true,
    providerData: {},
    kind: "pro",
    quantity: 1,
    price: null,
  });
});

test("a deleted Stripe subscription ends access whatever its period end says", () => {
  const parsed = parseStripeEvent(stripeEvent("customer.subscription.deleted", { status: "canceled" }));
  assert.equal(parsed.subscription.status, "expired");
});

test("Stripe's newer API puts the period end on the items, and a bad user id is ignored", () => {
  const object = { current_period_end: undefined, items: { data: [{ current_period_end: 1_803_000_000 }] }, metadata: { user_id: "not-a-uuid" } };
  const parsed = parseStripeEvent(stripeEvent("customer.subscription.created", object));
  assert.deepEqual(parsed.subscription.currentPeriodEnd, new Date(1_803_000_000_000));
  assert.equal(parsed.subscription.userId, null);
});

test("other Stripe events and junk carry no subscription", () => {
  assert.equal(parseStripeEvent(stripeEvent("invoice.paid")).subscription, null);
  assert.equal(parseStripeEvent(stripeEvent("checkout.session.completed")).subscription, null);
  for (const junk of [null, 5, "x", [], {}, { id: "evt" }, { type: "t" }]) assert.equal(parseStripeEvent(junk), null);
  assert.equal(parseStripeEvent({ id: "e", type: "customer.subscription.updated", data: {} }).subscription, null);
});

function recordingFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return reply(String(url), init);
  };
  fn.calls = calls;
  return fn;
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("a Stripe checkout is created for the user, reusing a known customer", async () => {
  const fetchImpl = recordingFetch(() => json(200, { url: "https://checkout.stripe.test/s1" }));
  const base = { secretKey: "sk_test", priceId: "price_1", userId: USER, email: "ada@example.com", successUrl: "https://x.test/ok", cancelUrl: "https://x.test/no" };

  assert.deepEqual(await createStripeCheckout(base, fetchImpl), { url: "https://checkout.stripe.test/s1" });
  const first = fetchImpl.calls[0];
  assert.equal(first.url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(first.init.headers.Authorization, "Bearer sk_test");
  const params = new URLSearchParams(first.init.body);
  assert.equal(params.get("mode"), "subscription");
  assert.equal(params.get("line_items[0][price]"), "price_1");
  assert.equal(params.get("client_reference_id"), USER);
  assert.equal(params.get("subscription_data[metadata][user_id]"), USER);
  assert.equal(params.get("customer_email"), "ada@example.com");
  assert.equal(params.has("customer"), false);

  await createStripeCheckout({ ...base, customerId: "cus_9" }, fetchImpl);
  const again = new URLSearchParams(fetchImpl.calls[1].init.body);
  assert.equal(again.get("customer"), "cus_9");
  assert.equal(again.has("customer_email"), false);
});

test("Stripe failures report only the status, and a missing address is an error", async () => {
  const base = { secretKey: "sk_test", priceId: "price_1", userId: USER, email: "ada@example.com", successUrl: "u", cancelUrl: "u" };
  await assert.rejects(
    createStripeCheckout(base, recordingFetch(() => json(402, { error: { message: "card for ada@example.com sk_test" } }))),
    (error) => /HTTP 402/.test(error.message) && !/ada@example\.com|sk_test/.test(error.message),
  );
  await assert.rejects(createStripeCheckout(base, recordingFetch(() => json(200, {}))), /checkout address/);

  const portalFetch = recordingFetch(() => json(200, { url: "https://billing.stripe.test/p1" }));
  assert.deepEqual(await createStripePortal({ secretKey: "sk", customerId: "cus_1", returnUrl: "https://x.test/billing" }, portalFetch), {
    url: "https://billing.stripe.test/p1",
  });
  assert.equal(new URLSearchParams(portalFetch.calls[0].init.body).get("customer"), "cus_1");
  await assert.rejects(createStripePortal({ secretKey: "sk", customerId: "c", returnUrl: "r" }, recordingFetch(() => json(500, {}))), /HTTP 500/);
});

// ---- Paystack ----

const PAYSTACK_KEY = "sk_test_paystack";
const PLAN = "PLN_pro";
const paystackSign = (body, key = PAYSTACK_KEY) => createHmac("sha512", key).update(body).digest("hex");

test("Paystack signatures: genuine passes; tampered, forged and malformed fail", () => {
  const body = '{"event":"subscription.create"}';
  assert.equal(verifyPaystackSignature(body, paystackSign(body), PAYSTACK_KEY), true);
  assert.equal(verifyPaystackSignature(body + " ", paystackSign(body), PAYSTACK_KEY), false);
  assert.equal(verifyPaystackSignature(body, paystackSign(body, "other"), PAYSTACK_KEY), false);
  for (const header of [null, "", "abc", "z".repeat(128), paystackSign(body).slice(1)]) {
    assert.equal(verifyPaystackSignature(body, header, PAYSTACK_KEY), false, String(header));
  }
  assert.equal(verifyPaystackSignature(body, paystackSign(body), ""), false);
});

test("a Paystack event id is stable for identical bodies and differs otherwise", () => {
  assert.equal(paystackEventId("a"), paystackEventId("a"));
  assert.notEqual(paystackEventId("a"), paystackEventId("b"));
  assert.match(paystackEventId("a"), /^body-[0-9a-f]{64}$/);
});

const paystackBody = (event, data) => JSON.stringify({ event, data });
const subscriptionData = (overrides = {}) => ({
  subscription_code: "SUB_1",
  status: "active",
  email_token: "tok_1",
  next_payment_date: "2026-12-03T12:00:00.000Z",
  customer: { customer_code: "CUS_1", email: "Ada@Example.com" },
  plan: { plan_code: PLAN, name: "Pro" },
  ...overrides,
});

test("Paystack subscription events become the common shape", () => {
  const created = parsePaystackEvent(paystackBody("subscription.create", subscriptionData()), PLAN);
  assert.equal(created.occurredAt, null);
  assert.deepEqual(created.subscription, {
    provider: "paystack",
    subscriptionId: "SUB_1",
    customerId: "CUS_1",
    userId: null,
    email: "ada@example.com",
    status: "active",
    currentPeriodEnd: new Date("2026-12-03T12:00:00.000Z"),
    cancelAtPeriodEnd: false,
    providerData: { emailToken: "tok_1" },
    kind: "pro",
    quantity: 1,
    price: null,
  });

  const notRenewing = parsePaystackEvent(paystackBody("subscription.not_renew", subscriptionData({ status: "non-renewing" })), PLAN);
  assert.equal(notRenewing.subscription.status, "active");
  assert.equal(notRenewing.subscription.cancelAtPeriodEnd, true);

  const disabled = parsePaystackEvent(paystackBody("subscription.disable", subscriptionData({ status: "cancelled", next_payment_date: null })), PLAN);
  assert.equal(disabled.subscription.status, "canceled");
  assert.equal(disabled.subscription.currentPeriodEnd, null);
  assert.equal(disabled.subscription.cancelAtPeriodEnd, true);
});

test("Paystack invoice events move a subscription in and out of past_due", () => {
  const failed = parsePaystackEvent(
    paystackBody("invoice.payment_failed", { subscription: subscriptionData({ status: "attention" }), customer: { email: "ada@example.com" } }),
    PLAN,
  );
  assert.equal(failed.subscription.status, "past_due");

  const paid = parsePaystackEvent(
    paystackBody("invoice.update", { paid: true, subscription: subscriptionData({ status: "attention" }), customer: { email: "ada@example.com" } }),
    PLAN,
  );
  assert.equal(paid.subscription.status, "active", "a paid invoice makes it current again");
  const unpaid = parsePaystackEvent(
    paystackBody("invoice.update", { paid: false, subscription: subscriptionData({ status: "attention" }), customer: { email: "ada@example.com" } }),
    PLAN,
  );
  assert.equal(unpaid.subscription.status, "past_due");
});

test("Paystack events for other plans, other event types and junk carry no subscription", () => {
  const other = parsePaystackEvent(paystackBody("subscription.create", subscriptionData({ plan: { plan_code: "PLN_other" } })), PLAN);
  assert.equal(other.subscription, null);
  const noPlan = parsePaystackEvent(paystackBody("subscription.create", subscriptionData({ plan: undefined })), PLAN);
  assert.equal(noPlan.subscription, null);
  assert.equal(parsePaystackEvent(paystackBody("charge.success", { amount: 100 }), PLAN).subscription, null);
  assert.equal(parsePaystackEvent("not json", PLAN), null);
  assert.equal(parsePaystackEvent("[]", PLAN), null);
  assert.equal(parsePaystackEvent('{"nope":1}', PLAN), null);
});

test("a Paystack checkout names the plan and the user, and failures leak nothing", async () => {
  const fetchImpl = recordingFetch(() => json(200, { status: true, data: { authorization_url: "https://checkout.paystack.test/a", reference: "ref_1" } }));
  const result = await initializePaystackCheckout(
    { secretKey: PAYSTACK_KEY, planCode: PLAN, amount: 500000, userId: USER, email: "ada@example.com", callbackUrl: "https://x.test/billing" },
    fetchImpl,
  );
  assert.deepEqual(result, { url: "https://checkout.paystack.test/a", reference: "ref_1" });
  assert.equal(fetchImpl.calls[0].url, "https://api.paystack.co/transaction/initialize");
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, `Bearer ${PAYSTACK_KEY}`);
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].init.body), {
    email: "ada@example.com",
    amount: 500000,
    plan: PLAN,
    callback_url: "https://x.test/billing",
    metadata: { user_id: USER },
  });

  const options = { secretKey: PAYSTACK_KEY, planCode: PLAN, amount: 1, userId: USER, email: "ada@example.com", callbackUrl: "u" };
  await assert.rejects(
    initializePaystackCheckout(options, recordingFetch(() => json(400, { status: false, message: "bad for ada@example.com" }))),
    (error) => /HTTP 400/.test(error.message) && !/ada@example\.com/.test(error.message),
  );
  await assert.rejects(initializePaystackCheckout(options, recordingFetch(() => json(200, { status: true, data: {} }))), /checkout address/);
  await assert.rejects(initializePaystackCheckout(options, recordingFetch(() => json(200, { status: false }))), /could not start checkout/);

  const disable = recordingFetch(() => json(200, { status: true }));
  await disablePaystackSubscription({ secretKey: PAYSTACK_KEY, subscriptionCode: "SUB_1", emailToken: "tok_1" }, disable);
  assert.equal(disable.calls[0].url, "https://api.paystack.co/subscription/disable");
  assert.deepEqual(JSON.parse(disable.calls[0].init.body), { code: "SUB_1", token: "tok_1" });
});

// ---- storing events ----

const sampleEvent = (overrides = {}) => ({
  eventId: "evt_1",
  type: "customer.subscription.updated",
  occurredAt: new Date("2026-11-03T10:00:00Z"),
  subscription: {
    provider: "stripe",
    subscriptionId: "sub_1",
    customerId: "cus_1",
    userId: USER,
    email: null,
    status: "active",
    currentPeriodEnd: new Date("2026-12-03T00:00:00Z"),
    cancelAtPeriodEnd: false,
    providerData: {},
    ...overrides,
  },
});

test("a new event is recorded and applied in one transaction", async () => {
  const db = fakeDb([
    [/INSERT INTO billing_events/, { rows: [{ event_id: "evt_1" }], rowCount: 1 }],
    [/SELECT id FROM auth_users WHERE id/, { rows: [{ id: USER }], rowCount: 1 }],
  ]);
  assert.equal(await applyBillingEvent("stripe", sampleEvent(), db), "applied");
  assert.deepEqual(verbs(db), ["BEGIN", "INSERT INTO", "SELECT id", "INSERT INTO", "COMMIT"]);
  const upsert = db.calls[3];
  assert.match(upsert.sql, /ON CONFLICT \(provider, provider_subscription_id\) DO UPDATE/);
  assert.match(upsert.sql, /EXCLUDED\.last_event_at >= billing_subscriptions\.last_event_at/);
  assert.match(upsert.sql, /COALESCE\(EXCLUDED\.current_period_end, billing_subscriptions\.current_period_end\)/);
  assert.deepEqual(upsert.params.slice(0, 7), [USER, "stripe", "cus_1", "sub_1", "active", new Date("2026-12-03T00:00:00Z"), false]);
  assert.deepEqual(upsert.params[8], new Date("2026-11-03T10:00:00Z"));
});

test("a repeated delivery changes nothing", async () => {
  const db = fakeDb();
  assert.equal(await applyBillingEvent("stripe", sampleEvent(), db), "duplicate");
  assert.deepEqual(verbs(db), ["BEGIN", "INSERT INTO", "COMMIT"]);
});

test("events that are not about a subscription are recorded and ignored", async () => {
  const db = fakeDb([[/INSERT INTO billing_events/, { rows: [{ event_id: "e" }], rowCount: 1 }]]);
  assert.equal(await applyBillingEvent("stripe", { ...sampleEvent(), subscription: null }, db), "ignored");
  assert.equal(db.calls.some((call) => /billing_subscriptions/.test(call.sql)), false);
});

test("the user is found by our id, then a known subscription, then the email", async () => {
  const recorded = [/INSERT INTO billing_events/, { rows: [{ event_id: "e" }], rowCount: 1 }];

  const byKnown = fakeDb([recorded, [/FROM billing_subscriptions WHERE provider/, { rows: [{ user_id: USER }], rowCount: 1 }]]);
  assert.equal(await applyBillingEvent("stripe", sampleEvent({ userId: null }), byKnown), "applied");
  assert.equal(byKnown.calls.find((call) => /INSERT INTO billing_subscriptions/.test(call.sql)).params[0], USER);

  const byEmail = fakeDb([recorded, [/SELECT id FROM auth_users WHERE email/, { rows: [{ id: USER }], rowCount: 1 }]]);
  assert.equal(await applyBillingEvent("paystack", sampleEvent({ provider: "paystack", userId: null, email: "ada@example.com" }), byEmail), "applied");
  assert.deepEqual(byEmail.calls.find((call) => /FROM auth_users WHERE email/.test(call.sql)).params, ["ada@example.com"]);

  const unknown = fakeDb([recorded]);
  assert.equal(await applyBillingEvent("paystack", sampleEvent({ provider: "paystack", userId: null, email: "who@example.com" }), unknown), "ignored");
  assert.equal(unknown.calls.some((call) => /INSERT INTO billing_subscriptions/.test(call.sql)), false);

  // An id we did not issue (not a real account) is not trusted.
  const forged = fakeDb([recorded]);
  assert.equal(await applyBillingEvent("stripe", sampleEvent({ userId: "22222222-2222-2222-2222-222222222222" }), forged), "ignored");
});

test("a database error rolls the whole event back so the provider retries", async () => {
  const db = fakeDb([
    [/INSERT INTO billing_events/, { rows: [{ event_id: "e" }], rowCount: 1 }],
    [/SELECT id FROM auth_users WHERE id/, { rows: [{ id: USER }], rowCount: 1 }],
    [/INSERT INTO billing_subscriptions/, () => { throw new Error("connection lost"); }],
  ]);
  await assert.rejects(applyBillingEvent("stripe", sampleEvent(), db), /connection lost/);
  assert.ok(verbs(db).includes("ROLLBACK"));
  assert.equal(verbs(db).includes("COMMIT"), false);
});

test("the summary prefers an entitled subscription over a newer ended one", async () => {
  const row = (provider, status, daysAhead, cancel = false) => ({
    provider,
    status,
    current_period_end: new Date(NOW.getTime() + daysAhead * DAY),
    cancel_at_period_end: cancel,
  });
  const db = fakeDb([[/FROM billing_subscriptions/, { rows: [row("stripe", "expired", -20), row("paystack", "active", 20, true)] }]]);
  const summary = await getSubscriptionSummary(USER, db, NOW);
  assert.equal(summary.provider, "paystack");
  assert.equal(summary.entitled, true);
  assert.equal(summary.cancelAtPeriodEnd, true);

  const ended = fakeDb([[/FROM billing_subscriptions/, { rows: [row("stripe", "expired", -20)] }]]);
  assert.equal((await getSubscriptionSummary(USER, ended, NOW)).entitled, false);
  assert.equal(await getSubscriptionSummary(USER, fakeDb(), NOW), null);
});

// ---- webhook endpoints ----

function webhookDeps(overrides = {}) {
  const seen = { applied: [], errors: [] };
  return {
    seen,
    deps: {
      apply: async (provider, event) => {
        seen.applied.push({ provider, event });
        return "applied";
      },
      logError: (message) => seen.errors.push(message),
      nowMs: () => NOW.getTime(),
      ...overrides,
    },
  };
}

test("the Stripe webhook checks the signature before doing anything", async () => {
  const body = JSON.stringify(stripeEvent("customer.subscription.updated"));
  const t = Math.floor(NOW.getTime() / 1000);
  const settings = { webhookSecret: STRIPE_SECRET };

  const good = webhookDeps();
  assert.deepEqual(await handleStripeWebhook(body, stripeSign(body, t), settings, good.deps), {
    status: 200,
    body: { received: true, result: "applied" },
  });
  assert.equal(good.seen.applied[0].provider, "stripe");
  assert.equal(good.seen.applied[0].event.subscription.subscriptionId, "sub_1");

  const forged = webhookDeps();
  assert.equal((await handleStripeWebhook(body, stripeSign(body, t, "whsec_attacker"), settings, forged.deps)).status, 400);
  assert.equal((await handleStripeWebhook(body, null, settings, forged.deps)).status, 400);
  assert.equal(forged.seen.applied.length, 0, "nothing is applied for an unsigned request");

  assert.equal((await handleStripeWebhook(body, stripeSign(body, t), {}, good.deps)).status, 503);

  const garbage = "not json";
  assert.equal((await handleStripeWebhook(garbage, stripeSign(garbage, t), settings, good.deps)).status, 400);
  const notAnEvent = "[]";
  assert.equal((await handleStripeWebhook(notAnEvent, stripeSign(notAnEvent, t), settings, good.deps)).status, 400);
});

test("our own failures ask the provider to retry, and repeats are acknowledged", async () => {
  const body = JSON.stringify(stripeEvent("customer.subscription.updated"));
  const t = Math.floor(NOW.getTime() / 1000);
  const failing = webhookDeps({ apply: async () => { throw new Error("db down"); } });
  const failed = await handleStripeWebhook(body, stripeSign(body, t), { webhookSecret: STRIPE_SECRET }, failing.deps);
  assert.equal(failed.status, 500);
  assert.equal(failing.seen.errors.length, 1);

  const repeat = webhookDeps({ apply: async () => "duplicate" });
  assert.deepEqual(await handleStripeWebhook(body, stripeSign(body, t), { webhookSecret: STRIPE_SECRET }, repeat.deps), {
    status: 200,
    body: { received: true, result: "duplicate" },
  });
});

test("the Paystack webhook checks the signature and only needs its own settings", async () => {
  const body = paystackBody("subscription.create", subscriptionData());
  const settings = { secretKey: PAYSTACK_KEY, planCode: PLAN };

  const good = webhookDeps();
  assert.equal((await handlePaystackWebhook(body, paystackSign(body), settings, good.deps)).status, 200);
  assert.equal(good.seen.applied[0].event.subscription.email, "ada@example.com");

  const forged = webhookDeps();
  assert.equal((await handlePaystackWebhook(body, paystackSign(body, "other"), settings, forged.deps)).status, 400);
  assert.equal((await handlePaystackWebhook(body + " ", paystackSign(body), settings, forged.deps)).status, 400);
  assert.equal(forged.seen.applied.length, 0);

  assert.equal((await handlePaystackWebhook(body, paystackSign(body), { secretKey: PAYSTACK_KEY }, good.deps)).status, 503);
  assert.equal((await handlePaystackWebhook(body, paystackSign(body), {}, good.deps)).status, 503);
  assert.equal((await handlePaystackWebhook("not json", paystackSign("not json"), settings, good.deps)).status, 400);
});

// ---- checkout, portal, cancel ----

function flowDeps(overrides = {}) {
  const log = { checkouts: [], portals: [], disabled: [], errors: [], attempts: new Map() };
  const deps = {
    config: () => ({
      stripe: { secretKey: "sk_live", priceId: "price_1", webhookSecret: "whsec" },
      paystack: { secretKey: "sk_paystack", planCode: PLAN, amount: 500000 },
    }),
    siteUrl: () => "https://app.test",
    getStripeCustomerId: async () => null,
    getCancellablePaystackSubscription: async () => ({ subscriptionCode: "SUB_1", emailToken: "tok_1" }),
    createStripeCheckout: async (options) => {
      log.checkouts.push({ provider: "stripe", options });
      return { url: "https://checkout.stripe.test/s" };
    },
    createStripePortal: async (options) => {
      log.portals.push(options);
      return { url: "https://billing.stripe.test/p" };
    },
    initializePaystackCheckout: async (options) => {
      log.checkouts.push({ provider: "paystack", options });
      return { url: "https://checkout.paystack.test/a", reference: "ref" };
    },
    disablePaystackSubscription: async (options) => {
      log.disabled.push(options);
    },
    recordAttempt: async (key) => {
      const count = (log.attempts.get(key) ?? 0) + 1;
      log.attempts.set(key, count);
      return count;
    },
    logError: (message) => log.errors.push(message),
    ...overrides,
  };
  return { deps, log };
}
const free = { id: USER, email: "ada@example.com", plan: "free" };

test("checkout sends a Free user to the chosen provider with return addresses and their id", async () => {
  const { deps, log } = flowDeps({ getStripeCustomerId: async () => "cus_9" });
  const stripe = await checkoutFlow(free, { provider: "stripe" }, deps);
  assert.deepEqual(stripe, { status: 200, body: { url: "https://checkout.stripe.test/s" } });
  assert.deepEqual(log.checkouts[0].options, {
    secretKey: "sk_live",
    priceId: "price_1",
    userId: USER,
    email: "ada@example.com",
    customerId: "cus_9",
    successUrl: "https://app.test/billing?checkout=success",
    cancelUrl: "https://app.test/billing?checkout=cancelled",
  });

  const paystack = await checkoutFlow(free, { provider: "paystack" }, deps);
  assert.deepEqual(paystack, { status: 200, body: { url: "https://checkout.paystack.test/a" } });
  assert.deepEqual(log.checkouts[1].options, {
    secretKey: "sk_paystack",
    planCode: PLAN,
    amount: 500000,
    userId: USER,
    email: "ada@example.com",
    callbackUrl: "https://app.test/billing?checkout=success",
  });
});

test("checkout refuses bad requests, existing Pro users, unconfigured providers and floods", async () => {
  const { deps, log } = flowDeps();
  for (const body of [null, {}, { provider: "paypal" }, { provider: 5 }, "stripe"]) {
    assert.equal((await checkoutFlow(free, body, deps)).status, 400, JSON.stringify(body));
  }
  const already = await checkoutFlow({ ...free, plan: "pro" }, { provider: "stripe" }, deps);
  assert.equal(already.status, 409);
  assert.match(already.body.error, /already have/);

  const noStripe = flowDeps({ config: () => ({ stripe: null, paystack: { secretKey: "k", planCode: PLAN, amount: 1 } }) });
  assert.equal((await checkoutFlow(free, { provider: "stripe" }, noStripe.deps)).status, 503);
  assert.equal((await checkoutFlow(free, { provider: "paystack" }, noStripe.deps)).status, 200);
  assert.equal(log.checkouts.length, 0);

  const flood = flowDeps();
  for (let attempt = 0; attempt < 10; attempt += 1) await checkoutFlow(free, { provider: "stripe" }, flood.deps);
  assert.equal((await checkoutFlow(free, { provider: "stripe" }, flood.deps)).status, 429);
});

test("a provider failure becomes a calm 502 and is logged, not shown", async () => {
  const { deps, log } = flowDeps({
    createStripeCheckout: async () => {
      throw new Error("Stripe could not start checkout (HTTP 500). secret detail");
    },
  });
  const result = await checkoutFlow(free, { provider: "stripe" }, deps);
  assert.equal(result.status, 502);
  assert.doesNotMatch(JSON.stringify(result.body), /secret detail|HTTP 500/);
  assert.equal(log.errors.length, 1);
});

test("the Stripe portal needs a Stripe customer; cancelling needs a cancellable Paystack subscription", async () => {
  const none = flowDeps();
  assert.equal((await portalFlow(free, none.deps)).status, 404);

  const has = flowDeps({ getStripeCustomerId: async () => "cus_1" });
  assert.deepEqual(await portalFlow(free, has.deps), { status: 200, body: { url: "https://billing.stripe.test/p" } });
  assert.deepEqual(has.log.portals[0], { secretKey: "sk_live", customerId: "cus_1", returnUrl: "https://app.test/billing" });
  assert.equal((await portalFlow(free, flowDeps({ config: () => ({ stripe: null, paystack: null }) }).deps)).status, 503);

  const cancelled = flowDeps();
  const result = await cancelFlow(free, cancelled.deps);
  assert.equal(result.status, 200);
  assert.match(result.body.message, /keep Pro until/);
  assert.deepEqual(cancelled.log.disabled[0], { secretKey: "sk_paystack", subscriptionCode: "SUB_1", emailToken: "tok_1" });

  assert.equal((await cancelFlow(free, flowDeps({ getCancellablePaystackSubscription: async () => null }).deps)).status, 404);
  assert.equal((await cancelFlow(free, flowDeps({ config: () => ({ stripe: null, paystack: null }) }).deps)).status, 503);
  const broken = flowDeps({ disablePaystackSubscription: async () => { throw new Error("boom"); } });
  assert.equal((await cancelFlow(free, broken.deps)).status, 502);
});

// ---------------------------------------------------------------- prices and payments

test("subscription prices are captured in the smallest unit with their period", () => {
  const stripe = parseStripeEvent(stripeEvent("customer.subscription.updated", {
    items: { data: [{ quantity: 1, price: { unit_amount: 1500, currency: "usd", recurring: { interval: "month", interval_count: 1 } } }] },
  }));
  assert.deepEqual(stripe.subscription.price, { amount: 1500, currency: "USD", interval: "month" });
  const quarterly = parseStripeEvent(stripeEvent("customer.subscription.updated", {
    items: { data: [{ price: { unit_amount: 4000, currency: "usd", recurring: { interval: "month", interval_count: 3 } } }] },
  }));
  assert.equal(quarterly.subscription.price.interval, "quarter");

  const paystack = parsePaystackEvent(paystackBody("subscription.create", subscriptionData({ plan: { plan_code: PLAN, amount: 1_500_000, interval: "monthly", currency: "NGN" } })), PLAN);
  assert.deepEqual(paystack.subscription.price, { amount: 1_500_000, currency: "NGN", interval: "month" });
});

test("Stripe paid and failed invoices and refunds become ledger entries", () => {
  const paid = parseStripeEvent(stripeEvent("invoice.paid", {
    id: "in_1", object: "invoice", amount_paid: 1500, currency: "usd", customer: "cus_1", customer_email: "Ada@Example.com",
    parent: { subscription_details: { subscription: "sub_1", metadata: { user_id: USER } } },
    status_transitions: { paid_at: 1_800_000_100 },
  }));
  assert.equal(paid.subscription, null);
  assert.deepEqual(paid.payment, {
    paymentId: "in_1", subscriptionId: "sub_1", customerId: "cus_1", userId: USER, email: "ada@example.com",
    amount: 1500, currency: "USD", status: "paid", occurredAt: new Date(1_800_000_100_000),
  });
  const failed = parseStripeEvent(stripeEvent("invoice.payment_failed", { id: "in_2", amount_due: 1500, currency: "usd", subscription: "sub_1" }));
  assert.equal(failed.payment.status, "failed");
  assert.equal(failed.payment.amount, 1500);
  assert.equal(failed.payment.subscriptionId, "sub_1");
  // A refund is keyed by the refund itself and points at the invoice the paid row is kept under.
  const refund = parseStripeEvent(stripeEvent("charge.refunded", { id: "ch_1", invoice: "in_1", amount_refunded: 1000, currency: "usd", customer: "cus_1",
    refunds: { data: [{ id: "re_2", amount: 500 }, { id: "re_1", amount: 500 }] } }));
  assert.deepEqual([refund.payment.status, refund.payment.amount, refund.payment.paymentId, refund.payment.refundOf, refund.payment.cumulative], ["refunded", 500, "re_2", "in_1", false]);
  // Without the refund list (newer API versions), the running total is kept and marked as such.
  const bare = parseStripeEvent(stripeEvent("charge.refunded", { id: "ch_1", invoice: "in_1", amount_refunded: 1000, currency: "usd" }));
  assert.deepEqual([bare.payment.amount, bare.payment.paymentId, bare.payment.cumulative], [1000, "ch_1:refunded:1000", true]);
});

test("Paystack charges for our plan, failed invoices and refunds become ledger entries", () => {
  const charge = parsePaystackEvent(paystackBody("charge.success", {
    reference: "ref_1", amount: 1_500_000, currency: "NGN", paid_at: "2026-12-07T10:00:00.000Z",
    customer: { customer_code: "CUS_1", email: "Ada@Example.com" }, plan: { plan_code: PLAN },
  }), PLAN);
  assert.deepEqual(charge.payment, {
    paymentId: "ref_1", subscriptionId: null, customerId: "CUS_1", userId: null, email: "ada@example.com",
    amount: 1_500_000, currency: "NGN", status: "paid", occurredAt: new Date("2026-12-07T10:00:00.000Z"),
  });
  // A charge for something else (no plan, or another plan) is not ours.
  assert.equal(parsePaystackEvent(paystackBody("charge.success", { reference: "ref_2", amount: 100, customer: {} }), PLAN).payment, null);
  assert.equal(parsePaystackEvent(paystackBody("charge.success", { reference: "ref_3", amount: 100, plan: { plan_code: "PLN_other" } }), PLAN).payment, null);
  const failed = parsePaystackEvent(paystackBody("invoice.payment_failed", {
    invoice_code: "INV_1", amount: 1_500_000, created_at: "2026-12-07T10:00:00.000Z", subscription: subscriptionData(),
  }), PLAN);
  assert.equal(failed.payment.status, "failed");
  assert.equal(failed.payment.subscriptionId, "SUB_1");
  assert.equal(failed.subscription.status, "past_due", "the subscription is still updated too");
  const refund = parsePaystackEvent(paystackBody("refund.processed", { id: 77, transaction_reference: "ref_1", amount: 500_000, currency: "NGN" }), PLAN);
  assert.deepEqual([refund.payment.status, refund.payment.amount, refund.payment.paymentId, refund.payment.refundOf], ["refunded", 500_000, "refund:77", "ref_1"]);
});

test("a payment is kept once, with its user found from the subscription, and a refund inherits the charge", async () => {
  const calls = [];
  const db = {
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      calls.push({ text, params });
      if (text.startsWith("INSERT INTO billing_events")) return { rows: [{ event_id: params[1] }], rowCount: 1 };
      if (text.startsWith("SELECT user_id FROM billing_subscriptions")) return { rows: [{ user_id: USER }] };
      if (text.startsWith("SELECT user_id, provider_subscription_id, currency FROM billing_payments")) return params[1] === "in_1" ? { rows: [{ user_id: USER, provider_subscription_id: "sub_1", currency: "USD" }] } : { rows: [] };
      if (text.startsWith("SELECT COALESCE(SUM(amount)")) return { rows: [{ total: "500" }] };
      if (text.startsWith("INSERT INTO billing_payments")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  const paid = { eventId: "evt_p", type: "invoice.paid", occurredAt: new Date(), subscription: null,
    payment: { paymentId: "in_1", subscriptionId: "sub_1", customerId: "cus_1", userId: null, email: null, amount: 1500, currency: "USD", status: "paid", occurredAt: new Date() } };
  assert.equal(await applyBillingEvent("stripe", paid, db), "applied");
  const insert = calls.find((call) => call.text.startsWith("INSERT INTO billing_payments"));
  assert.deepEqual(insert.params.slice(0, 7), ["stripe", "in_1", USER, "sub_1", 1500, "USD", "paid"]);

  calls.length = 0;
  const refund = { eventId: "evt_r", type: "charge.refunded", occurredAt: new Date(), subscription: null,
    payment: { paymentId: "re_1", refundOf: "in_1", subscriptionId: null, customerId: null, userId: null, email: null, amount: 500, currency: "USD", status: "refunded", occurredAt: new Date() } };
  assert.equal(await applyBillingEvent("stripe", refund, db), "applied");
  const refundInsert = calls.find((call) => call.text.startsWith("INSERT INTO billing_payments"));
  assert.deepEqual(refundInsert.params.slice(0, 6), ["stripe", "re_1", USER, "sub_1", 500, "USD"]);
  assert.equal(refundInsert.params.at(-1), "in_1");

  // A running total keeps only the new part: 1000 refunded so far, 500 already recorded.
  calls.length = 0;
  const second = { ...refund, eventId: "evt_r2", payment: { ...refund.payment, paymentId: "ch_1:refunded:1000", amount: 1000, cumulative: true } };
  assert.equal(await applyBillingEvent("stripe", second, db), "applied");
  assert.equal(calls.find((call) => call.text.startsWith("INSERT INTO billing_payments")).params[4], 500);

  // A refund of a charge that is not in the ledger (not a Pro payment) is ignored.
  calls.length = 0;
  const stranger = { ...refund, eventId: "evt_r3", payment: { ...refund.payment, paymentId: "re_9", refundOf: "in_other" } };
  assert.equal(await applyBillingEvent("stripe", stranger, db), "ignored");
  assert.equal(calls.some((call) => call.text.startsWith("INSERT INTO billing_payments")), false);
});

// ---- yearly Pro ----

test("yearly checkout uses the yearly price or plan, and is refused where none is set up", async () => {
  const yearlyConfig = () => ({
    stripe: { secretKey: "sk_live", priceId: "price_1", annualPriceId: "price_year", webhookSecret: "whsec" },
    paystack: { secretKey: "sk_paystack", planCode: PLAN, amount: 500000, annualPlanCode: "PLN_year", annualAmount: 5000000 },
  });
  const { deps, log } = flowDeps({ config: yearlyConfig });
  assert.equal((await checkoutFlow(free, { provider: "stripe", interval: "year" }, deps)).status, 200);
  assert.equal(log.checkouts[0].options.priceId, "price_year");
  assert.equal((await checkoutFlow(free, { provider: "paystack", interval: "year" }, deps)).status, 200);
  assert.equal(log.checkouts[1].options.planCode, "PLN_year");
  assert.equal(log.checkouts[1].options.amount, 5000000);
  // Monthly stays the default, and anything unknown means monthly.
  await checkoutFlow(free, { provider: "stripe" }, deps);
  await checkoutFlow(free, { provider: "stripe", interval: "week" }, deps);
  assert.equal(log.checkouts[2].options.priceId, "price_1");
  assert.equal(log.checkouts[3].options.priceId, "price_1");

  const monthlyOnly = flowDeps();
  const refused = await checkoutFlow(free, { provider: "stripe", interval: "year" }, monthlyOnly.deps);
  assert.equal(refused.status, 503);
  assert.equal(monthlyOnly.log.checkouts.length, 0, "no checkout is opened at the monthly price by mistake");
});

test("Paystack events for the yearly plan are ours; other plans still are not", () => {
  const yearly = subscriptionData({ plan: { plan_code: "PLN_year", name: "Pro yearly" } });
  const parsed = parsePaystackEvent(paystackBody("subscription.create", yearly), [PLAN, "PLN_year"]);
  assert.equal(parsed.subscription?.subscriptionId, "SUB_1");
  assert.equal(parsePaystackEvent(paystackBody("subscription.create", yearly), PLAN).subscription, null, "unknown to a monthly-only setup");
  const other = subscriptionData({ plan: { plan_code: "PLN_other" } });
  assert.equal(parsePaystackEvent(paystackBody("subscription.create", other), [PLAN, "PLN_year"]).subscription, null);
});
