import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson, requireUser } from "../../../../lib/server/http";
import { marketsFlow, updateMarketsFlow } from "../../../../lib/server/markets-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = "Market settings are temporarily unavailable. Try again shortly.";

/** The markets this user can pick from, plus their country and CFD status. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await marketsFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** Sets the country of residence and/or records acceptance of the CFD risk warning. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await updateMarketsFlow(auth.user, parsed.body, {
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
