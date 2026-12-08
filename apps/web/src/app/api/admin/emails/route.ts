import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "../../../../lib/server/http";
import { adminTemplatesFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every email template with its category and declared variables. Admins only. */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, "comms.view");
  if (auth.response) return auth.response;
  const result = adminTemplatesFlow();
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
}
