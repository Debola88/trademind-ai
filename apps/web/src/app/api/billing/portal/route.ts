import { NextRequest } from "next/server";
import { portalFlow } from "../../../../lib/server/billing-flows";
import { runBillingFlow } from "../../../../lib/server/billing-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Opens Stripe's customer portal (update card, cancel, invoices) for the signed-in user. */
export async function POST(request: NextRequest) {
  return runBillingFlow(request, (user) => portalFlow(user), "The billing portal is temporarily unavailable.", {
    readBody: false,
  });
}
