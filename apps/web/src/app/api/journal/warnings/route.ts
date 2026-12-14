import { NextResponse, type NextRequest } from "next/server";
import { approvalCounts, listJournal } from "@trademind/api/lib/journal/store";
import { overrideWarnings } from "@trademind/shared/journal/override";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the person's own journal says about overriding their rules; null parts mean nothing to warn about. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const [trades, approvals] = await Promise.all([listJournal(auth.user.id, { limit: 300 }), approvalCounts(auth.user.id)]);
    return NextResponse.json(overrideWarnings(trades, approvals), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Override warnings failed.", error);
    // A warning is a courtesy: never block the page it sits on.
    return NextResponse.json({ reject: null, manual: null }, { headers: { "Cache-Control": "private, no-store" } });
  }
}
