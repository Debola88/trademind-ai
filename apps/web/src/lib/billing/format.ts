import { PLAN_LIMITS, type PlanLimits } from "@trademind/shared/tester/entitlements";
import { getInstrument } from "@trademind/shared/instruments/registry";

// Wording for the Plan & billing page, kept as plain functions so it can be tested.

export type SubscriptionView = {
  provider: "stripe" | "paystack";
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  entitled: boolean;
};

export type BillingView = {
  plan: "free" | "pro";
  source: "subscription" | "granted" | null;
  subscription: SubscriptionView | null;
  providers: { stripe: boolean; paystack: boolean };
  /** Which providers also have a yearly price. Absent on older servers. */
  annual?: { stripe: boolean; paystack: boolean };
  /** The limits in force, including any the owner changed. */
  plans?: { free: PlanLimits; pro: PlanLimits };
  /** Payments and refunds, newest first; amounts in the smallest currency unit. */
  payments?: Array<{ id: string; provider: string; amount: number; currency: string; status: "paid" | "failed" | "refunded"; occurredAt: string }>;
};

/** "₦5,000.00" / "$12.00" from an amount in the smallest unit. */
export function formatMoney(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase() }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

const PROVIDER_NAME = { stripe: "card (Stripe)", paystack: "Paystack" } as const;

export function formatDate(iso: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : null;
}

/** One or two sentences about the user's current plan. */
export function describePlan(view: BillingView): string[] {
  if (view.plan === "free") {
    const lapsed = view.subscription && !view.subscription.entitled;
    return [
      "You are on the Free plan.",
      ...(lapsed ? ["Your previous subscription has ended."] : []),
    ];
  }
  if (view.source === "granted") {
    return ["You are on the Pro plan. It was added to your account directly, so there is nothing to pay or manage here."];
  }
  const subscription = view.subscription;
  if (!subscription) return ["You are on the Pro plan."];
  const via = PROVIDER_NAME[subscription.provider];
  const end = formatDate(subscription.currentPeriodEnd);
  const lines = [`You are on the Pro plan, paid by ${via}.`];
  if (subscription.cancelAtPeriodEnd) {
    lines.push(end ? `It will not renew. You keep Pro until ${end}.` : "It will not renew.");
  } else if (subscription.status === "past_due") {
    lines.push("Your last payment did not go through. Update your payment details to keep Pro.");
  } else if (end) {
    lines.push(`It renews on ${end}.`);
  }
  return lines;
}

const insightsText = (value: number | null) => (value === null ? "All" : value === 1 ? "First insight only" : `First ${value}`);
const countText = (value: number | null) => (value === null ? "Unlimited" : String(value));

const TIMEFRAME_WORDS: Record<string, string> = { M15: "15-minute", H1: "1-hour", H4: "4-hour", D1: "daily" };

export type ComparisonRow = { label: string; free: string; pro: string };

/** The Free versus Pro table, generated from the same limits the server enforces. */
export function comparisonRows(
  plans: { free: PlanLimits; pro: PlanLimits } = PLAN_LIMITS,
  { cfdEnabled = false, nlStrategyEnabled = false, telegramEnabled = false }: { cfdEnabled?: boolean; nlStrategyEnabled?: boolean; telegramEnabled?: boolean } = {},
): ComparisonRow[] {
  // Markets a plan includes that are actually offered: CFDs only once switched on.
  const pairs = (plan: PlanLimits) => {
    const offered = plan.pairs.filter((symbol) => cfdEnabled || getInstrument(symbol)?.assetClass === "fx");
    if (offered.length === 1) return offered[0];
    const fx = offered.filter((symbol) => getInstrument(symbol)?.assetClass === "fx").length;
    const cfds = offered.length - fx;
    return cfds > 0 ? `${fx} FX pairs, ${cfds} CFD markets` : `${fx} FX pairs`;
  };
  const frames = (plan: PlanLimits) => plan.entryTimeframes.map((frame) => TIMEFRAME_WORDS[frame] ?? frame).join(", ");
  // What is stored, not the plan ceiling: daily prices keep about 4 years (1,000 candles) and hourly about 1.5
  // (10,000 candles), see marketCandleRetentionLimits. The ceiling only matters if more is ever stored.
  const history = (plan: PlanLimits) =>
    plan.historyDays >= 365 * 2 ? "All stored prices: about 4 years daily, 1.5 years hourly" : `${Math.round(plan.historyDays / 30)} months`;
  return [
    { label: "Markets", free: pairs(plans.free), pro: pairs(plans.pro) },
    { label: "Entry charts", free: frames(plans.free), pro: frames(plans.pro) },
    { label: "History for entry charts", free: history(plans.free), pro: history(plans.pro) },
    { label: "Tests per month", free: countText(plans.free.testsPerMonth), pro: countText(plans.pro.testsPerMonth) },
    { label: "Saved strategies", free: String(plans.free.savedStrategies), pro: String(plans.pro.savedStrategies) },
    { label: "Strategies running at once", free: String(plans.free.activeDeployments), pro: String(plans.pro.activeDeployments) },
    {
      label: "Prop challenge odds",
      free: plans.free.propChallenge === "full" ? "Every firm, risk finder, Challenge Guard" : "FTMO 2-Step pass chance",
      pro: plans.pro.propChallenge === "full" ? "Every firm, risk finder, Challenge Guard" : "FTMO 2-Step pass chance",
    },
    { label: "Plain-English findings on each test", free: "Top 2", pro: "All" },
    { label: "Trade journal insights", free: insightsText(plans.free.journalInsights), pro: insightsText(plans.pro.journalInsights) },
    { label: "\"Is it overfit?\" check", free: plans.free.robustnessCheck ? "Included" : "Not included", pro: plans.pro.robustnessCheck ? "Included" : "Not included" },
    { label: "Portfolio Lab: strategies as one account, sizing advice", free: plans.free.portfolioLab ? "Included" : "Not included", pro: plans.pro.portfolioLab ? "Included" : "Not included" },
    { label: "Execution quality: slippage per broker account", free: plans.free.executionReport ? "Included" : "Not included", pro: plans.pro.executionReport ? "Included" : "Not included" },
    { label: "Strategy rules that read another market (bond yields, gold, S&P 500)", free: plans.free.crossMarketSignals ? "Included" : "Not included", pro: plans.pro.crossMarketSignals ? "Included" : "Not included" },
    { label: "Parameter stability map", free: plans.free.stabilityMap ? "Included" : "Not included", pro: plans.pro.stabilityMap ? "Included" : "Not included" },
    { label: "MetaTrader 4/5 (any broker)", free: plans.free.metatraderLogin ? "Included" : "Not included", pro: plans.pro.metatraderLogin ? "Included" : "Not included" },
    ...(telegramEnabled
      ? [{ label: "Telegram alerts and one-tap approvals", free: plans.free.telegramAlerts ? "Included" : "Not included", pro: plans.pro.telegramAlerts ? "Included" : "Not included" }]
      : []),
    // Only listed once describing strategies in words is switched on.
    ...(nlStrategyEnabled
      ? [{ label: "Strategies described in words, per day", free: plans.free.translationsPerDay === 0 ? "Not included" : countText(plans.free.translationsPerDay), pro: countText(plans.pro.translationsPerDay) }]
      : []),
  ];
}
