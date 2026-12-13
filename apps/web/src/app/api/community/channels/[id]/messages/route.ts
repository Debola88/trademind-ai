import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../../lib/server/route";
import { messagesFlow, postFlow } from "../../../../../../lib/server/community-flows";
import { badId, isUuid } from "../../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Sharing a strategy re-runs its test on the server (see verified-test.ts), up to 40 seconds.
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/** ?after=<time> for new messages (polling), ?before=<time> for older ones. */
export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user) => messagesFlow(user, id, request.nextUrl.searchParams), { unavailable: "Messages are temporarily unavailable." });
}

/** { body, replyTo?, shareStrategyId? } */
export async function POST(request: NextRequest, context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  return userRoute(request, (user, body) => postFlow(user, id, body), { unavailable: "The message could not be sent.", readBody: true });
}
