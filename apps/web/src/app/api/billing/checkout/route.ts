import { NextRequest } from "next/server";
import { checkoutFlow } from "../../../../lib/server/billing-flows";
import { runBillingFlow } from "../../../../lib/server/billing-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts a Pro checkout with Stripe or Paystack and returns the address to send the browser to. */
export async function POST(request: NextRequest) {
  return runBillingFlow(request, (user, body) => checkoutFlow(user, body), "Checkout is temporarily unavailable.", {
    readBody: true,
  });
}
