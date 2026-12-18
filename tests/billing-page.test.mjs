import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BillingPage } from "../apps/web/src/components/pages/billing-page.tsx";
import { billingApi } from "../apps/web/src/lib/billing/api.ts";
import { comparisonRows, describePlan, formatDate } from "../apps/web/src/lib/billing/format.ts";
import { PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

const providers = { stripe: true, paystack: true };
const subscription = (changes = {}) => ({
  provider: "stripe",
  status: "active",
  currentPeriodEnd: "2026-12-03T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  entitled: true,
  ...changes,
});

test("dates are shown in plain words, and bad ones are dropped", () => {
  assert.equal(formatDate("2026-12-03T00:00:00.000Z"), "3 December 2026");
  assert.equal(formatDate(null), null);
  assert.equal(formatDate("not a date"), null);
});

test("the plan is described by where it comes from and what happens next", () => {
  assert.deepEqual(describePlan({ plan: "free", source: null, subscription: null, providers }), ["You are on the Free plan."]);

  const lapsed = describePlan({ plan: "free", source: null, subscription: subscription({ status: "expired", entitled: false }), providers });
  assert.deepEqual(lapsed, ["You are on the Free plan.", "Your previous subscription has ended."]);

  const granted = describePlan({ plan: "pro", source: "granted", subscription: null, providers });
  assert.match(granted[0], /added to your account directly/);

  const renewing = describePlan({ plan: "pro", source: "subscription", subscription: subscription(), providers });
  assert.deepEqual(renewing, ["You are on the Pro plan, paid by card (Stripe).", "It renews on 3 December 2026."]);

  const ending = describePlan({
    plan: "pro",
    source: "subscription",
    subscription: subscription({ provider: "paystack", cancelAtPeriodEnd: true }),
    providers,
  });
  assert.deepEqual(ending, ["You are on the Pro plan, paid by Paystack.", "It will not renew. You keep Pro until 3 December 2026."]);

  const failing = describePlan({ plan: "pro", source: "subscription", subscription: subscription({ status: "past_due" }), providers });
  assert.match(failing[1], /did not go through/);
});

test("the plan comparison is generated from the limits the server enforces", () => {
  const rows = Object.fromEntries(comparisonRows().map((row) => [row.label, row]));
  assert.equal(rows["Markets"].free, "EUR/USD");
  assert.equal(rows["Markets"].pro, "8 FX pairs");
  const withCfds = Object.fromEntries(comparisonRows(undefined, { cfdEnabled: true }).map((row) => [row.label, row]));
  assert.equal(withCfds["Markets"].pro, "8 FX pairs, 17 CFD markets");
  assert.equal(rows["Entry charts"].free, "1-hour, 4-hour, daily");
  assert.equal(rows["Entry charts"].pro, "15-minute, 1-hour, 4-hour, daily");
  assert.equal(rows["History for entry charts"].free, "12 months");
  assert.match(rows["History for entry charts"].pro, /All stored prices/);
  assert.equal(rows["Tests per month"].free, String(PLAN_LIMITS.free.testsPerMonth));
  assert.equal(rows["Tests per month"].pro, "Unlimited");
  assert.equal(rows["Saved strategies"].free, String(PLAN_LIMITS.free.savedStrategies));
  assert.equal(rows["Saved strategies"].pro, String(PLAN_LIMITS.pro.savedStrategies));
  assert.equal(rows["Strategies running at once"].pro, String(PLAN_LIMITS.pro.activeDeployments));
  assert.equal(rows["Strategies described in words, per day"], undefined, "hidden until the feature is on");
  const withWords = Object.fromEntries(comparisonRows(undefined, { nlStrategyEnabled: true }).map((row) => [row.label, row]));
  assert.equal(withWords["Strategies described in words, per day"].free, "Not included");
  assert.equal(withWords["Strategies described in words, per day"].pro, String(PLAN_LIMITS.pro.translationsPerDay));

  // A change to the limits changes the table.
  const changed = comparisonRows({ ...PLAN_LIMITS, free: { ...PLAN_LIMITS.free, testsPerMonth: 7 } });
  assert.equal(changed.find((row) => row.label === "Tests per month").free, "7");
});

test("the billing page shows the plan comparison and a disclaimer from its first render", () => {
  const html = renderToStaticMarkup(createElement(BillingPage));
  for (const text of ["Plan &amp; billing", "What each plan includes", "Markets", "Unlimited", "not predictions or financial advice", "Loading…"]) {
    assert.ok(html.includes(text), text);
  }
  // Nothing about paying is offered until the account's plan is known.
  assert.equal(html.includes("Upgrade to Pro"), false);
  assert.equal(html.includes("Cancel subscription"), false);
});

test("the billing client sends the right requests and reports server messages", async () => {
  const calls = [];
  const original = globalThis.fetch;
  let reply = new Response(JSON.stringify({ url: "https://pay.test/x" }), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return reply;
  };
  try {
    assert.deepEqual(await billingApi.checkout("paystack"), { url: "https://pay.test/x" });
    await billingApi.portal();
    await billingApi.cancel();
    await billingApi.get();
    assert.deepEqual(
      calls.map((call) => `${call.init.method ?? "GET"} ${call.url}`),
      ["POST /api/billing/checkout", "POST /api/billing/portal", "POST /api/billing/cancel", "GET /api/billing"],
    );
    assert.deepEqual(JSON.parse(calls[0].init.body), { provider: "paystack", interval: "month" });

    reply = new Response(JSON.stringify({ error: "You already have the Pro plan." }), { status: 409, headers: { "content-type": "application/json" } });
    await assert.rejects(billingApi.checkout("stripe"), /You already have the Pro plan\./);
    reply = new Response("<html>", { status: 500 });
    await assert.rejects(billingApi.get(), /The request failed \(HTTP 500\)\./);
    globalThis.fetch = async () => {
      throw new TypeError("offline");
    };
    await assert.rejects(billingApi.get(), /Could not reach the server/);
  } finally {
    globalThis.fetch = original;
  }
});

test("plan table: journal insights read naturally", () => {
  const rows = Object.fromEntries(comparisonRows().map((row) => [row.label, row]));
  assert.equal(rows["Trade journal insights"].free, "First insight only");
  assert.equal(rows["Trade journal insights"].pro, "All");
});
