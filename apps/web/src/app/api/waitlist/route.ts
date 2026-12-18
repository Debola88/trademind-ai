import { NextRequest } from "next/server";
import { waitlistFlow } from "../../../lib/server/account-flows";
import { runFlow } from "../../../lib/server/account-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { email }: asks to be told when registration opens. Public, rate limited, and the same answer for a repeat. */
export async function POST(request: NextRequest) {
  return runFlow(request, waitlistFlow, "The waitlist is temporarily unavailable. Please try again.");
}
