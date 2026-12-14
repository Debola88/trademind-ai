import { NextResponse, type NextRequest } from "next/server";
import { ACTIVITY_COLUMNS, activityLog } from "@trademind/api/lib/activity-log";
import { toCsv } from "@trademind/shared/export/csv";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The account's trading activity as a CSV: ?days=90 (1 to 1095) or ?from=YYYY-MM-DD&to=YYYY-MM-DD. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const params = request.nextUrl.searchParams;
  const day = (value: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(`${value}T00:00:00Z`) : null);
  let from = day(params.get("from"));
  let to = day(params.get("to"));
  if (to) to = new Date(to.getTime() + 86_400_000);
  if (!from || !to) {
    const days = Number(params.get("days") ?? 90);
    if (!Number.isInteger(days) || days < 1 || days > 1095) return NextResponse.json({ error: "Choose between 1 and 1095 days." }, { status: 400 });
    to = new Date(Date.now() + 1000);
    from = new Date(to.getTime() - days * 86_400_000);
  }
  if (from >= to || to.getTime() - from.getTime() > 1096 * 86_400_000) return NextResponse.json({ error: "Choose a period of up to three years." }, { status: 400 });
  try {
    const { rows, truncated } = await activityLog(auth.user.id, { from, to });
    return new NextResponse(toCsv([...ACTIVITY_COLUMNS], rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="corratrade-activity-${from.toISOString().slice(0, 10)}-to-${new Date(to.getTime() - 1).toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
        ...(truncated ? { "X-Activity-Truncated": "true" } : {}),
      },
    });
  } catch (error) {
    console.error("Activity log export failed.", error);
    return NextResponse.json({ error: "The activity log could not be exported right now." }, { status: 503 });
  }
}
