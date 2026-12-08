import { NextResponse, type NextRequest } from "next/server";
import { recordAdminAction } from "@trademind/api/lib/admin-audit";
import { clientIp, readJson, requireAdmin } from "../../../../lib/server/http";
import { adminBroadcastFlow, adminTermsNoticeFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * { template: "product-update" | "marketing", variables, action: "preview" | "send", confirmAudience }
 * or { action: "terms-notice" } to email everyone that the terms changed.
 * Only people who opted in to the category, and are not suppressed, receive a broadcast.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request, "comms.send");
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const action = (parsed.body as { action?: unknown } | null)?.action;
    const result = action === "terms-notice" ? await adminTermsNoticeFlow() : await adminBroadcastFlow(auth.user, parsed.body);
    // Previews change nothing; anything that sends is recorded.
    if (action !== "preview" && result.status < 300) {
      const input = (parsed.body ?? {}) as { template?: unknown };
      await recordAdminAction(auth.user, {
        action: action === "terms-notice" ? "email.terms_notice" : "email.broadcast",
        target: typeof input.template === "string" ? input.template : null,
        detail: result.body,
        ip: clientIp(request),
      });
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Broadcast failed.", error);
    return NextResponse.json({ error: "The broadcast could not be queued." }, { status: 503 });
  }
}
