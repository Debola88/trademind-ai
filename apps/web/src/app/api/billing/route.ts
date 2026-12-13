import { NextRequest, NextResponse } from "next/server";
import { billingConfig, billingEnabled } from "@trademind/api/lib/billing/config";
import { getSubscriptionSummary, listMyPayments } from "@trademind/api/lib/billing/store";
import { currentPlanLimits } from "@trademind/api/lib/plan-settings";
import { requireUser } from "../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in user's plan, subscription, and which payment methods are available. */
export async function GET(request: NextRequest) {
  if (!billingEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const config = billingConfig();
    const [subscription, payments] = await Promise.all([getSubscriptionSummary(auth.user.id), listMyPayments(auth.user.id)]);
    const paid = subscription?.entitled === true;
    return NextResponse.json(
      {
        plan: auth.user.plan,
        // "subscription" when paid for, "granted" when the owner upgraded the account.
        source: auth.user.plan === "pro" ? (paid ? "subscription" : "granted") : null,
        subscription,
        providers: { stripe: config.stripe !== null, paystack: config.paystack !== null },
        // Which providers also have a yearly price set up.
        annual: { stripe: Boolean(config.stripe?.annualPriceId), paystack: Boolean(config.paystack?.annualPlanCode) },
        plans: currentPlanLimits(),
        payments,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to load billing details.", error);
    return NextResponse.json({ error: "Billing details are temporarily unavailable." }, { status: 503 });
  }
}
