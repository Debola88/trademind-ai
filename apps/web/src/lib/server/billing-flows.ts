import { rateLimitKey } from "@trademind/api/lib/account-store";
import { recordLoginAttempt } from "@trademind/api/lib/auth";
import { billingConfig, type BillingConfig } from "@trademind/api/lib/billing/config";
import {
  disablePaystackSubscription,
  initializePaystackCheckout,
} from "@trademind/api/lib/billing/paystack";
import {
  getCancellablePaystackSubscription,
  getStripeCustomerId,
} from "@trademind/api/lib/billing/store";
import { createStripeCheckout, createStripePortal } from "@trademind/api/lib/billing/stripe";
import { siteUrl } from "@trademind/api/lib/email";
import type { FlowResult } from "./account-flows";

// The signed-in billing actions as plain functions of (user, input,
// dependencies), so each branch is testable without a payment provider.

export type BillingUser = { id: string; email: string; plan: string };

export type BillingDeps = {
  config: () => BillingConfig;
  siteUrl: () => string;
  getStripeCustomerId: typeof getStripeCustomerId;
  getCancellablePaystackSubscription: typeof getCancellablePaystackSubscription;
  createStripeCheckout: typeof createStripeCheckout;
  createStripePortal: typeof createStripePortal;
  initializePaystackCheckout: typeof initializePaystackCheckout;
  disablePaystackSubscription: typeof disablePaystackSubscription;
  recordAttempt: (key: string) => Promise<number>;
  logError: (message: string, error: unknown) => void;
};

export const realBillingDeps: BillingDeps = {
  config: billingConfig,
  siteUrl,
  getStripeCustomerId,
  getCancellablePaystackSubscription,
  createStripeCheckout,
  createStripePortal,
  initializePaystackCheckout,
  disablePaystackSubscription,
  recordAttempt: recordLoginAttempt,
  logError: (message, error) => console.error(message, error),
};

const providerFailure = (action: string): FlowResult => ({
  status: 502,
  body: { error: `The payment provider could not ${action}. Please try again in a few minutes.` },
});

export async function checkoutFlow(
  user: BillingUser,
  body: unknown,
  deps: BillingDeps = realBillingDeps,
): Promise<FlowResult> {
  const provider = body !== null && typeof body === "object" ? (body as { provider?: unknown }).provider : undefined;
  if (provider !== "stripe" && provider !== "paystack") {
    return { status: 400, body: { error: "Choose Stripe or Paystack." } };
  }
  const interval = (body as { interval?: unknown } | null)?.interval === "year" ? "year" : "month";
  // Covers paid subscribers and accounts upgraded by hand: either way there is nothing to buy.
  if (user.plan === "pro") {
    return { status: 409, body: { error: "You already have the Pro plan." } };
  }
  const config = deps.config();
  if (provider === "stripe" ? !config.stripe : !config.paystack) {
    return {
      status: 503,
      body: { error: `Payments with ${provider === "stripe" ? "Stripe" : "Paystack"} are not available yet.` },
    };
  }
  const annualMissing = interval === "year" && (provider === "stripe" ? !config.stripe?.annualPriceId : !config.paystack?.annualPlanCode);
  if (annualMissing) return { status: 503, body: { error: "The yearly plan is not available yet." } };
  if ((await deps.recordAttempt(rateLimitKey("checkout", user.id))) > 10) {
    return { status: 429, body: { error: "Too many attempts. Wait 15 minutes and try again." } };
  }

  try {
    const base = deps.siteUrl();
    if (provider === "stripe" && config.stripe) {
      const session = await deps.createStripeCheckout({
        secretKey: config.stripe.secretKey,
        priceId: interval === "year" ? (config.stripe.annualPriceId ?? config.stripe.priceId) : config.stripe.priceId,
        userId: user.id,
        email: user.email,
        customerId: await deps.getStripeCustomerId(user.id),
        successUrl: `${base}/billing?checkout=success`,
        cancelUrl: `${base}/billing?checkout=cancelled`,
      });
      return { status: 200, body: { url: session.url } };
    }
    if (config.paystack) {
      const session = await deps.initializePaystackCheckout({
        secretKey: config.paystack.secretKey,
        planCode: interval === "year" ? (config.paystack.annualPlanCode ?? config.paystack.planCode) : config.paystack.planCode,
        amount: interval === "year" ? (config.paystack.annualAmount ?? config.paystack.amount) : config.paystack.amount,
        userId: user.id,
        email: user.email,
        callbackUrl: `${base}/billing?checkout=success`,
      });
      return { status: 200, body: { url: session.url } };
    }
  } catch (error) {
    deps.logError("Could not start a checkout.", error);
    return providerFailure("start checkout");
  }
  return providerFailure("start checkout");
}

export async function portalFlow(user: BillingUser, deps: BillingDeps = realBillingDeps): Promise<FlowResult> {
  const config = deps.config();
  if (!config.stripe) return { status: 503, body: { error: "The billing portal is not available yet." } };
  try {
    const customerId = await deps.getStripeCustomerId(user.id);
    if (!customerId) {
      return { status: 404, body: { error: "There is no card subscription to manage." } };
    }
    const session = await deps.createStripePortal({
      secretKey: config.stripe.secretKey,
      customerId,
      returnUrl: `${deps.siteUrl()}/billing`,
    });
    return { status: 200, body: { url: session.url } };
  } catch (error) {
    deps.logError("Could not open the billing portal.", error);
    return providerFailure("open the billing portal");
  }
}

export async function cancelFlow(user: BillingUser, deps: BillingDeps = realBillingDeps): Promise<FlowResult> {
  const config = deps.config();
  if (!config.paystack) return { status: 503, body: { error: "Cancelling is not available yet." } };
  try {
    const subscription = await deps.getCancellablePaystackSubscription(user.id);
    if (!subscription) {
      return { status: 404, body: { error: "There is no active Paystack subscription to cancel." } };
    }
    await deps.disablePaystackSubscription({
      secretKey: config.paystack.secretKey,
      subscriptionCode: subscription.subscriptionCode,
      emailToken: subscription.emailToken,
    });
    return {
      status: 200,
      body: {
        success: true,
        message: "Your subscription will not renew. You keep Pro until the period you paid for ends.",
      },
    };
  } catch (error) {
    deps.logError("Could not cancel a subscription.", error);
    return providerFailure("cancel the subscription");
  }
}
