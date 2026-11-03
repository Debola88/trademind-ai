// Which payment providers are set up on this deployment. Prices are kept in the
// providers' dashboards, not here: Stripe is pointed at a Price, Paystack at a
// Plan, and each charges what its dashboard says.

export type BillingConfig = {
  stripe: { secretKey: string; priceId: string; webhookSecret: string } | null;
  paystack: { secretKey: string; planCode: string; amount: number } | null;
};

const read = (name: string) => process.env[name]?.trim() || undefined;

export function billingConfig(): BillingConfig {
  const stripeKey = read("STRIPE_SECRET_KEY");
  const stripePrice = read("STRIPE_PRICE_PRO");
  const stripeSecret = read("STRIPE_WEBHOOK_SECRET");
  const paystackKey = read("PAYSTACK_SECRET_KEY");
  const paystackPlan = read("PAYSTACK_PLAN_PRO");
  // Paystack wants an amount in the smallest unit (kobo for NGN) alongside the
  // plan; the plan's own price is what is charged, so this should match it.
  const paystackAmount = Number(read("PAYSTACK_PRO_AMOUNT"));

  return {
    stripe:
      stripeKey && stripePrice && stripeSecret
        ? { secretKey: stripeKey, priceId: stripePrice, webhookSecret: stripeSecret }
        : null,
    paystack:
      paystackKey && paystackPlan && Number.isInteger(paystackAmount) && paystackAmount > 0
        ? { secretKey: paystackKey, planCode: paystackPlan, amount: paystackAmount }
        : null,
  };
}
