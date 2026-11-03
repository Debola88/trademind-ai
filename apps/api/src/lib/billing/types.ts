export type Provider = "stripe" | "paystack";

/** One status vocabulary for every provider; each provider's own names are mapped to these. */
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "expired";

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
};

/** What a webhook delivery meant, before it touches the database. */
export type ParsedBillingEvent = {
  eventId: string;
  type: string;
  /** When the provider says it happened, if it says (Stripe does, Paystack does not). */
  occurredAt: Date | null;
  subscription: NormalizedSubscription | null;
};
