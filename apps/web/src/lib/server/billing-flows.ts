import { rateLimitKey } from "@trademind/api/lib/account-store";
import { recordLoginAttempt } from "@trademind/api/lib/auth";
import { billingConfig, type BillingConfig } from "@trademind/api/lib/billing/config";
import {
  disablePaystackSubscription,
  ensurePaystackSeatPlan,
  initializePaystackCheckout,
} from "@trademind/api/lib/billing/paystack";
import {
  getCancellablePaystackSubscription,
  getStripeCustomerId,
} from "@trademind/api/lib/billing/store";
import { createStripeCheckout, createStripePortal } from "@trademind/api/lib/billing/stripe";
import { siteUrl } from "@trademind/api/lib/email";
import { membershipOf, ownerSharesPro, proOnlyThroughTeam } from "@trademind/api/lib/team/store";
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
  ensurePaystackSeatPlan: typeof ensurePaystackSeatPlan;
  isTeamMember: (userId: string) => Promise<boolean>;
  /** False for someone whose Pro is only a free trial: a team cannot share that. */
  ownerSharesPro?: (userId: string) => Promise<boolean>;
  /** True when the person's Pro is only the team's, so they may still buy Pro of their own. */
  proOnlyThroughTeam?: (userId: string) => Promise<boolean>;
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
  ensurePaystackSeatPlan,
  isTeamMember: async (userId) => (await membershipOf(userId)) !== null,
  proOnlyThroughTeam,
  ownerSharesPro,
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
  const wantsSeats = (body as { kind?: unknown } | null)?.kind === "seats";
  if (wantsSeats) return seatsCheckout(user, provider, (body as { seats?: unknown }).seats, deps);
  const interval = (body as { interval?: unknown } | null)?.interval === "year" ? "year" : "month";
  // Covers paid subscribers and accounts upgraded by hand: either way there is nothing to buy.
  if (user.plan === "pro" && !(deps.proOnlyThroughTeam && (await deps.proOnlyThroughTeam(user.id)))) {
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

/** Most seats one purchase can be for. */
export const MAX_SEATS_PER_PURCHASE = 20;

/** Buying team seats: a monthly subscription of its own, a number of seats at the per-seat price. */
async function seatsCheckout(user: BillingUser, provider: "stripe" | "paystack", seatsInput: unknown, deps: BillingDeps): Promise<FlowResult> {
  const seats = typeof seatsInput === "number" && Number.isInteger(seatsInput) ? seatsInput : NaN;
  if (!(seats >= 1 && seats <= MAX_SEATS_PER_PURCHASE)) {
    return { status: 400, body: { error: `Choose between 1 and ${MAX_SEATS_PER_PURCHASE} seats.` } };
  }
  // Members share an owner's plan; only someone with Pro of their own can run a team.
  if (user.plan !== "pro") return { status: 403, body: { error: "Team seats are for accounts on Pro. Subscribe to Pro first.", code: "PRO_FEATURE" } };
  if (deps.ownerSharesPro && !(await deps.ownerSharesPro(user.id))) {
    return { status: 403, body: { error: "Seats need a Pro plan you have subscribed to. A free trial cannot be shared with a team.", code: "PRO_FEATURE" } };
  }
  if (await deps.isTeamMember(user.id)) return { status: 409, body: { error: "You are a member of another team, so you cannot buy seats of your own." } };
  const config = deps.config();
  const stripeReady = Boolean(config.stripe?.seatPriceId);
  const paystackReady = Boolean(config.paystack?.seatAmount);
  if (provider === "stripe" ? !stripeReady : !paystackReady) {
    return { status: 503, body: { error: "Team seats cannot be bought with that provider yet." } };
  }
  if ((await deps.recordAttempt(rateLimitKey("checkout", user.id))) > 10) {
    return { status: 429, body: { error: "Too many attempts. Wait 15 minutes and try again." } };
  }
  try {
    const base = deps.siteUrl();
    if (provider === "stripe" && config.stripe?.seatPriceId) {
      const session = await deps.createStripeCheckout({
        secretKey: config.stripe.secretKey,
        priceId: config.stripe.seatPriceId,
        seats,
        userId: user.id,
        email: user.email,
        customerId: await deps.getStripeCustomerId(user.id),
        successUrl: `${base}/settings?seats=success`,
        cancelUrl: `${base}/settings?seats=cancelled`,
      });
      return { status: 200, body: { url: session.url } };
    }
    if (config.paystack?.seatAmount) {
      // The plan for exactly this many seats, so every renewal charges for all of them.
      const plan = await deps.ensurePaystackSeatPlan({ secretKey: config.paystack.secretKey, seats, unitAmount: config.paystack.seatAmount });
      const session = await deps.initializePaystackCheckout({
        secretKey: config.paystack.secretKey,
        planCode: plan.planCode,
        amount: plan.amount,
        seats,
        userId: user.id,
        email: user.email,
        callbackUrl: `${base}/settings?seats=success`,
      });
      return { status: 200, body: { url: session.url } };
    }
  } catch (error) {
    deps.logError("Could not start a seats checkout.", error);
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

export async function cancelFlow(user: BillingUser, deps: BillingDeps = realBillingDeps, body: unknown = null): Promise<FlowResult> {
  const config = deps.config();
  if (!config.paystack) return { status: 503, body: { error: "Cancelling is not available yet." } };
  const seats = (body as { kind?: unknown } | null)?.kind === "seats";
  try {
    const subscription = await deps.getCancellablePaystackSubscription(user.id, undefined, seats ? "seats" : "pro");
    if (!subscription) {
      return { status: 404, body: { error: seats ? "There is no active Paystack seats subscription to cancel." : "There is no active Paystack subscription to cancel." } };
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
        message: seats ? "Your seats will not renew. Members keep them until the period you paid for ends." : "Your subscription will not renew. You keep Pro until the period you paid for ends.",
      },
    };
  } catch (error) {
    deps.logError("Could not cancel a subscription.", error);
    return providerFailure("cancel the subscription");
  }
}
