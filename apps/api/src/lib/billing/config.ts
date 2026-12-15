// Which payment providers are set up on this deployment. Prices are kept in the
// providers' dashboards, not here: Stripe is pointed at a Price, Paystack at a
// Plan, and each charges what its dashboard says.

export type BillingConfig = {
  // The annual price/plan is optional: without it only monthly is offered.
  stripe: { secretKey: string; priceId: string; annualPriceId?: string; seatPriceId?: string; webhookSecret: string } | null;
  paystack: { secretKey: string; planCode: string; amount: number; annualPlanCode?: string; annualAmount?: number; seatPlanCode?: string; seatAmount?: number } | null;
};

const read = (name: string) => process.env[name]?.trim() || undefined;

/**
 * Paid plans are off unless NEXT_PUBLIC_BILLING_ENABLED=true. While off there is
 * no billing page or menu entry, the billing endpoints and webhooks refuse, and
 * the sign-in query does not read the billing tables at all, so the billing
 * migration is not needed. (NEXT_PUBLIC_ so the menu can follow it; changing it
 * needs a redeploy.)
 */
export function billingEnabled() {
  return process.env.NEXT_PUBLIC_BILLING_ENABLED === "true";
}

export function billingConfig(): BillingConfig {
  if (!billingEnabled()) return { stripe: null, paystack: null };
  const stripeKey = read("STRIPE_SECRET_KEY");
  const stripePrice = read("STRIPE_PRICE_PRO");
  const stripeSecret = read("STRIPE_WEBHOOK_SECRET");
  const paystackKey = read("PAYSTACK_SECRET_KEY");
  const paystackPlan = read("PAYSTACK_PLAN_PRO");
  // Paystack wants an amount in the smallest unit (kobo for NGN) alongside the
  // plan; the plan's own price is what is charged, so this should match it.
  const paystackAmount = Number(read("PAYSTACK_PRO_AMOUNT"));
  const stripeAnnual = read("STRIPE_PRICE_PRO_ANNUAL");
  const paystackAnnualPlan = read("PAYSTACK_PLAN_PRO_ANNUAL");
  const paystackAnnualAmount = Number(read("PAYSTACK_PRO_ANNUAL_AMOUNT"));
  // Team seats: one more price/plan, charged per seat per month.
  const stripeSeat = read("STRIPE_PRICE_SEAT");
  const paystackSeatPlan = read("PAYSTACK_PLAN_SEAT");
  const paystackSeatAmount = Number(read("PAYSTACK_SEAT_AMOUNT"));
  const paystackSeatOk = Boolean(paystackSeatPlan) && Number.isInteger(paystackSeatAmount) && paystackSeatAmount > 0;
  const paystackAnnualOk = Boolean(paystackAnnualPlan) && Number.isInteger(paystackAnnualAmount) && paystackAnnualAmount > 0;

  return {
    stripe:
      stripeKey && stripePrice && stripeSecret
        ? { secretKey: stripeKey, priceId: stripePrice, ...(stripeAnnual ? { annualPriceId: stripeAnnual } : {}), ...(stripeSeat ? { seatPriceId: stripeSeat } : {}), webhookSecret: stripeSecret }
        : null,
    paystack:
      paystackKey && paystackPlan && Number.isInteger(paystackAmount) && paystackAmount > 0
        ? {
            secretKey: paystackKey,
            planCode: paystackPlan,
            amount: paystackAmount,
            ...(paystackAnnualOk ? { annualPlanCode: paystackAnnualPlan, annualAmount: paystackAnnualAmount } : {}),
            ...(paystackSeatOk ? { seatPlanCode: paystackSeatPlan, seatAmount: paystackSeatAmount } : {}),
          }
        : null,
  };
}
