import { NextResponse, type NextRequest } from "next/server";
import { ACTIVITY_COLUMNS } from "@trademind/api/lib/activity-log";
import { teamActivity } from "@trademind/api/lib/team/store";
import { toCsv } from "@trademind/shared/export/csv";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every active member's trading activity as one CSV: ?days=90 (1 to 365). Read-only, for the team's owner. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const days = Number(request.nextUrl.searchParams.get("days") ?? 90);
  if (!Number.isInteger(days) || days < 1 || days > 365) return NextResponse.json({ error: "Choose between 1 and 365 days." }, { status: 400 });
  try {
    const to = new Date(Date.now() + 1000);
    const { rows, truncated } = await teamActivity(auth.user.id, { from: new Date(to.getTime() - days * 86_400_000), to });
    return new NextResponse(toCsv(["member", ...ACTIVITY_COLUMNS], rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="corratrade-team-activity-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
        ...(truncated ? { "X-Activity-Truncated": "true" } : {}),
      },
    });
  } catch (error) {
    console.error("Team activity export failed.", error);
    return NextResponse.json({ error: "The team activity could not be exported right now." }, { status: 503 });
  }
}
