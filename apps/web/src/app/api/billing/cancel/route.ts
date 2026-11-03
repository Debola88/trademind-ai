import { NextRequest } from "next/server";
import { cancelFlow } from "../../../../lib/server/billing-flows";
import { runBillingFlow } from "../../../../lib/server/billing-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stops a Paystack subscription from renewing. Access continues until the paid period ends. */
export async function POST(request: NextRequest) {
  return runBillingFlow(request, (user) => cancelFlow(user), "Cancelling is temporarily unavailable.", {
    readBody: false,
  });
}
