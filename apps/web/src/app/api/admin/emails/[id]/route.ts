import { NextResponse, type NextRequest } from "next/server";
import { recordAdminAction } from "@trademind/api/lib/admin-audit";
import { clientIp, requireAdmin } from "../../../../../lib/server/http";
import { adminPreviewFlow, adminTestSendFlow } from "../../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** The template rendered with its sample data (subject, HTML and text). */
export async function GET(request: NextRequest, context: Context) {
  const auth = await requireAdmin(request, "comms.view");
  if (auth.response) return auth.response;
  const { id } = await context.params;
  try {
    const result = adminPreviewFlow(auth.user, id);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "The template could not be rendered." }, { status: 500 });
  }
}

/** Sends the template with sample data to the admin's own address. */
export async function POST(request: NextRequest, context: Context) {
  const auth = await requireAdmin(request, "comms.send");
  if (auth.response) return auth.response;
  const { id } = await context.params;
  try {
    const result = await adminTestSendFlow(auth.user, id);
    if (result.status < 300) await recordAdminAction(auth.user, { action: "email.test_send", target: id, ip: clientIp(request) });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Test email failed.", error);
    return NextResponse.json({ error: "The test email could not be queued." }, { status: 503 });
  }
}
