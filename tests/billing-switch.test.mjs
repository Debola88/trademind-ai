import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";
import test from "node:test";
import { sessionUserSql } from "../apps/api/src/lib/auth.ts";
import { billingConfig, billingEnabled } from "../apps/api/src/lib/billing/config.ts";
import { passwordResetEmail, verificationEmail } from "../apps/api/src/lib/email.ts";
import { GET as billingGet } from "../apps/web/src/app/api/billing/route.ts";
import { POST as stripeWebhook } from "../apps/web/src/app/api/billing/webhooks/stripe/route.ts";
import { POST as paystackWebhook } from "../apps/web/src/app/api/billing/webhooks/paystack/route.ts";
import BillingRoute from "../apps/web/src/app/(app)/billing/page.tsx";
import { checkoutFlow, portalFlow, cancelFlow, realBillingDeps } from "../apps/web/src/lib/server/billing-flows.ts";
import { BRAND_DESCRIPTION, BRAND_NAME, BRAND_TAGLINE } from "../packages/shared/src/brand.mjs";

const FULL_BILLING_ENV = {
  STRIPE_SECRET_KEY: "sk_test",
  STRIPE_PRICE_PRO: "price_1",
  STRIPE_WEBHOOK_SECRET: "whsec_1",
  PAYSTACK_SECRET_KEY: "sk_paystack",
  PAYSTACK_PLAN_PRO: "PLN_1",
  PAYSTACK_PRO_AMOUNT: "500000",
};

function withEnv(changes, body) {
  const previous = {};
  for (const [key, value] of Object.entries(changes)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    const result = body();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("paid plans are off unless the switch is exactly 'true'", () => {
  for (const value of [undefined, "", "false", "TRUE", "1", "yes"]) {
    withEnv({ NEXT_PUBLIC_BILLING_ENABLED: value }, () => assert.equal(billingEnabled(), false, String(value)));
  }
  withEnv({ NEXT_PUBLIC_BILLING_ENABLED: "true" }, () => assert.equal(billingEnabled(), true));
});

test("with the switch off, no provider is offered even if every key is set", () => {
  withEnv({ ...FULL_BILLING_ENV, NEXT_PUBLIC_BILLING_ENABLED: undefined }, () => {
    assert.deepEqual(billingConfig(), { stripe: null, paystack: null });
  });
  withEnv({ ...FULL_BILLING_ENV, NEXT_PUBLIC_BILLING_ENABLED: "true" }, () => {
    const config = billingConfig();
    assert.equal(config.stripe.priceId, "price_1");
    assert.equal(config.paystack.planCode, "PLN_1");
    assert.equal(config.paystack.amount, 500000);
  });
});

test("with the switch off, the sign-in query never reads the billing table", () => {
  const off = sessionUserSql(false);
  assert.doesNotMatch(off, /billing_subscriptions/);
  assert.match(off, /users\.role = 'superadmin' OR users\.plan = 'pro' OR users\.trial_ends_at > now\(\) OR users\.comp_pro_until > now\(\) OR EXISTS \(\s+SELECT 1 FROM team_members[\s\S]*THEN 'pro' ELSE users\.plan END AS plan/);

  const on = sessionUserSql(true);
  assert.match(on, /billing_subscriptions/);
  assert.match(on, /CASE WHEN users\.role = 'superadmin' OR users\.plan = 'pro' OR users\.trial_ends_at > now\(\) OR users\.comp_pro_until > now\(\) OR EXISTS/);

  // Free Pro given until a date counts in both, and staff permissions are loaded with the session.
  for (const sql of [off, on]) {
    assert.match(sql, /users\.comp_pro_until > now\(\)/);
    assert.match(sql, /FROM staff_permissions AS sp WHERE sp\.user_id = users\.id/);
  }

  // Whatever the switch says, a session still needs an active, confirmed account.
  for (const sql of [off, on]) {
    assert.match(sql, /sessions\.token_hash = \$1/);
    assert.match(sql, /sessions\.expires_at > now\(\)/);
    assert.match(sql, /users\.is_active = true/);
    assert.match(sql, /users\.email_verified_at IS NOT NULL/);
  }
});

test("with the switch off, the billing page, endpoint, webhooks and actions are all closed", async () => {
  await withEnv({ ...FULL_BILLING_ENV, NEXT_PUBLIC_BILLING_ENABLED: undefined }, async () => {
    // The page itself says paid plans are not open (Upgrade buttons point here), instead of a 404; it holds no billing actions.
    const closedPage = renderToStaticMarkup(BillingRoute());
    assert.match(closedPage, /Pro subscriptions open soon/);
    assert.doesNotMatch(closedPage, /Pay with|Upgrade to Pro<\/h/);

    const api = await billingGet(new Request("http://localhost/api/billing"));
    assert.equal(api.status, 404);

    const body = "{}";
    const stripe = await stripeWebhook(new Request("http://localhost/api/billing/webhooks/stripe", { method: "POST", body, headers: { "stripe-signature": "t=1,v1=" + "a".repeat(64) } }));
    assert.equal(stripe.status, 503);
    const paystack = await paystackWebhook(new Request("http://localhost/api/billing/webhooks/paystack", { method: "POST", body, headers: { "x-paystack-signature": "a".repeat(128) } }));
    assert.equal(paystack.status, 503);

    const user = { id: "11111111-1111-1111-1111-111111111111", email: "ada@example.com", plan: "free" };
    assert.equal((await checkoutFlow(user, { provider: "stripe" }, realBillingDeps)).status, 503);
    assert.equal((await checkoutFlow(user, { provider: "paystack" }, realBillingDeps)).status, 503);
    assert.equal((await portalFlow(user, realBillingDeps)).status, 503);
    assert.equal((await cancelFlow(user, realBillingDeps)).status, 503);
  });

  withEnv({ NEXT_PUBLIC_BILLING_ENABLED: "true" }, () => {
    assert.ok(BillingRoute(), "the page renders once billing is switched on");
  });
});

test("the product is called CorraTrade everywhere a user can see it", () => {
  assert.equal(BRAND_NAME, "CorraTrade");
  assert.ok(BRAND_TAGLINE.length > 0 && BRAND_DESCRIPTION.length > 0);
  for (const email of [verificationEmail("a@b.com", "https://x.test/v?token=t"), passwordResetEmail("a@b.com", "https://x.test/r?token=t")]) {
    for (const text of [email.subject, email.text, email.html]) {
      assert.match(text, /CorraTrade/);
      assert.doesNotMatch(text, /TradeMind/i);
    }
  }
});
