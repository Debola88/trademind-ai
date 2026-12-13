import type { Metadata } from "next";
import { headers } from "next/headers";
import { currentPlanLimits, ensurePlanSettings } from "@trademind/api/lib/plan-settings";
import { TRIAL_DAYS } from "@trademind/api/lib/signup-guard";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { isEnabled } from "@trademind/shared/flags";
import { comparisonRows } from "@/lib/billing/format";
import { PricingView } from "@/components/marketing/landing/pricing";
import { PublicShell } from "@/components/marketing/landing/shell";

export const metadata: Metadata = { title: "Pricing", description: "Start free. Pro opens every market, the long history, live accounts and the full toolkit." };
// Limits the owner edits in the admin console and the sign-up switch are read at request time.
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  await ensurePlanSettings();
  // Naira only where Paystack can take it (Nigeria); dollars everywhere else. Unknown (local dev): both.
  const h = await headers();
  const country = (h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry") ?? "").toUpperCase();
  const currencies = country === "NG" ? (["ngn"] as const) : country && country !== "XX" && country !== "T1" ? (["usd"] as const) : (["usd", "ngn"] as const);
  const plans = currentPlanLimits();
  const rows = comparisonRows(plans, { cfdEnabled: isEnabled("cfd"), nlStrategyEnabled: isEnabled("nlStrategy") });
  const signupOpen = process.env.PUBLIC_SIGNUP_ENABLED === "true";
  const { free, pro } = plans;
  const freeHighlights = [
    "EUR/USD to test on",
    `${free.testsPerMonth} tests a month, ${free.savedStrategies} saved strategies`,
    "Describe or build strategies rule by rule",
    "Paper trading and practice broker accounts",
    "Costs included in every test",
  ];
  const proHighlights = [
    "Every forex pair and CFD market",
    `${Math.round(pro.historyDays / 365)} years of history, unlimited tests`,
    `${pro.savedStrategies} saved strategies, ${pro.activeDeployments} running at once`,
    "Live broker accounts and MetaTrader 4/5",
    "Overfit check, stability map, Portfolio Lab",
    "Prop firm challenge simulator and Challenge Guard",
  ];
  return (
    <PublicShell signupOpen={signupOpen}>
      <PricingView currencies={[...currencies]} signupOpen={signupOpen} billingOn={billingEnabled()} trialDays={TRIAL_DAYS} rows={rows} freeHighlights={freeHighlights} proHighlights={proHighlights} />
    </PublicShell>
  );
}
