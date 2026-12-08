import type { NextRequest } from "next/server";
import { FeedbackError, sendFeedback } from "@trademind/api/lib/feedback";
import { userRoute } from "../../../lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { kind, body, page }: a message to the CorraTrade team. */
export function POST(request: NextRequest) {
  return userRoute(
    request,
    async (user, body) => {
      try {
        return { status: 201, body: await sendFeedback(user, (body ?? {}) as Record<string, unknown>) };
      } catch (error) {
        if (error instanceof FeedbackError) return { status: 400, body: { error: error.message } };
        throw error;
      }
    },
    { unavailable: "Your message could not be sent. Please try again.", readBody: true },
  );
}
