export type Provider = "stripe" | "paystack";

/** One status vocabulary for every provider; each provider's own names are mapped to these. */
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "expired";

export type BillingInterval = "week" | "month" | "quarter" | "half_year" | "year";

/** A subscription as the rest of the app sees it, whichever provider it came from. */
export type NormalizedSubscription = {
  provider: Provider;
  subscriptionId: string;
  customerId: string | null;
  /** Our user id when the provider carried it (Stripe metadata); otherwise resolved by email. */
  userId: string | null;
  email: string | null;
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  providerData: Record<string, unknown>;
  /** "pro" (default) or "seats": a bought number of team seats, which is not Pro. */
  kind?: "pro" | "seats";
  /** How many seats a "seats" subscription is for. */
  quantity?: number;
  /** What it renews at, when the event says (amount in the smallest unit: cents, kobo). */
  price?: { amount: number; currency: string; interval: BillingInterval } | null;
};

/** One payment event (a charge, a failed charge or a refund), whichever provider it came from. */
export type NormalizedPayment = {
  /** The provider's id for the charge or invoice; for a refund, the refund's own id. */
  paymentId: string;
  /** Refunds only: the id of the payment refunded, as it was recorded when paid. */
  refundOf?: string | null;
  /** Refunds only: `amount` is the total refunded so far, not this refund alone. */
  cumulative?: boolean;
  subscriptionId: string | null;
  customerId: string | null;
  userId: string | null;
  email: string | null;
  /** In the smallest unit of the currency (cents, kobo). */
  amount: number;
  currency: string;
  status: "paid" | "failed" | "refunded";
  occurredAt: Date | null;
};

/** What a webhook delivery meant, before it touches the database. */
export type ParsedBillingEvent = {
  eventId: string;
  type: string;
  /** When the provider says it happened, if it says (Stripe does, Paystack does not). */
  occurredAt: Date | null;
  subscription: NormalizedSubscription | null;
  /** A payment the event reports, to keep in the ledger. */
  payment?: NormalizedPayment | null;
};
