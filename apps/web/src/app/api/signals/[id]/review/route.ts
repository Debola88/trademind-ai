import { NextResponse, type NextRequest } from "next/server";
import { isEnabled } from "@trademind/shared/flags";
import { requireUser } from "../../../../../lib/server/http";
import { reviewSignalFlow } from "../../../../../lib/server/signal-review-flows";
import { badId, isUuid } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Context = { params: Promise<{ id: string }> };

/** An AI explanation of one of the user's strategy signals (explanation only; never used to trade). */
export async function POST(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  // Switched off (the default): no AI model is called, so no tokens are spent.
  if (!isEnabled("aiReviews")) return NextResponse.json({ error: "AI reviews are switched off." }, { status: 404 });
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    const result = await reviewSignalFlow(auth.user, id);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Signal review failed.", error);
    return NextResponse.json({ error: "The explanation is temporarily unavailable." }, { status: 503 });
  }
}
