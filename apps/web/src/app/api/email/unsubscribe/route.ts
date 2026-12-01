import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "../../../../lib/server/http";
import { unsubscribeFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unsubscribe with a signed token. Two callers:
 *   - mail apps' one-click button (RFC 8058): POST ?token=… with the form body
 *     "List-Unsubscribe=One-Click", no cookies, no confirmation;
 *   - the /unsubscribe page's button: POST with JSON { token }.
 */
export async function POST(request: NextRequest) {
  let token = request.nextUrl.searchParams.get("token");
  if (!token && request.headers.get("content-type")?.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    token = typeof body?.token === "string" ? body.token : null;
  }
  try {
    const result = await unsubscribeFlow(token, { ip: clientIp(request), userAgent: request.headers.get("user-agent") });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Unsubscribe failed.", error);
    return NextResponse.json({ error: "Unsubscribing is temporarily unavailable. Try again shortly." }, { status: 503 });
  }
}
