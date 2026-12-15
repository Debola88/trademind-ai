import { NextRequest } from "next/server";
import { cancelFlow } from "../../../../lib/server/billing-flows";
import { runBillingFlow } from "../../../../lib/server/billing-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stops a Paystack seats subscription from renewing. Members keep their seats until the paid period ends. */
export async function POST(request: NextRequest) {
  return runBillingFlow(request, (user) => cancelFlow(user, undefined, { kind: "seats" }), "Cancelling is temporarily unavailable.", {
    readBody: false,
  });
}
