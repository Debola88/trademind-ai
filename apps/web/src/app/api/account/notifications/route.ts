import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson, requireUser } from "../../../../lib/server/http";
import { preferencesFlow, updatePreferencesFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = "Notification settings are temporarily unavailable.";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await preferencesFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** { category, inApp?, email? } or { analytics: boolean }. Email changes are recorded as consent. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await updatePreferencesFlow(auth.user, parsed.body, { ip: clientIp(request), userAgent: request.headers.get("user-agent") });
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
