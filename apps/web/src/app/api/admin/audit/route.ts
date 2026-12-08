import { NextResponse, type NextRequest } from "next/server";
import { listAdminActions } from "@trademind/api/lib/admin-audit";
import { requireAdmin } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The latest actions taken with admin rights, newest first. */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, "audit.view");
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ entries: await listAdminActions(200) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("The audit log could not be read.", error);
    return NextResponse.json({ error: "The audit log could not be loaded." }, { status: 503 });
  }
}
