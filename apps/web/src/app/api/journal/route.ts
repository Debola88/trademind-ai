import { NextResponse, type NextRequest } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { deleteReview, journalCounts, JournalError, listJournal, saveReview } from "@trademind/api/lib/journal/store";
import { journalInsights, validateReview } from "@trademind/shared/journal/journal";
import { readJson, requireUser } from "../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = "The trade journal is temporarily unavailable.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kindOf = (value: unknown) => (value === "paper" || value === "broker" ? value : null);

function failure(error: unknown) {
  if (error instanceof JournalError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(UNAVAILABLE, error);
  return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
}

/** Closed trades with their reviews, and what the reviews show (all of it on Pro). */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    // Insights come from the newest trades in the list; the totals cover every closed trade.
    const [trades, { closed, reviewed }] = await Promise.all([listJournal(auth.user.id), journalCounts(auth.user.id)]);
    const { insights } = journalInsights(trades);
    const limit = getEntitlements(auth.user).limits.journalInsights;
    const shown = limit === null ? insights : insights.slice(0, limit);
    return NextResponse.json({ trades, reviewed, closed, insights: shown, lockedInsights: insights.length - shown.length }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

/** Saves a review: { kind, tradeId, review: { followedPlan, moods, tags, lesson } }. */
export async function PUT(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = (parsed.body ?? {}) as { kind?: unknown; tradeId?: unknown; review?: unknown };
  const kind = kindOf(body.kind);
  if (!kind || typeof body.tradeId !== "string" || !UUID.test(body.tradeId)) {
    return NextResponse.json({ error: "Choose a trade to review." }, { status: 400 });
  }
  const review = validateReview(body.review);
  if (!review.ok) return NextResponse.json({ error: review.error }, { status: 400 });
  try {
    await saveReview(auth.user.id, kind, body.tradeId, review.value);
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

/** Removes a review: ?kind=paper&tradeId=... */
export async function DELETE(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const kind = kindOf(request.nextUrl.searchParams.get("kind"));
  const tradeId = request.nextUrl.searchParams.get("tradeId") ?? "";
  if (!kind || !UUID.test(tradeId)) return NextResponse.json({ error: "Choose a review to remove." }, { status: 400 });
  try {
    await deleteReview(auth.user.id, kind, tradeId);
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}
