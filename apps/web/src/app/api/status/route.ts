import { NextResponse } from "next/server";
import { publicStatus } from "@trademind/api/lib/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: whether each part of the service is working. No sign-in needed. */
export async function GET() {
  try {
    return NextResponse.json(await publicStatus(), { headers: { "Cache-Control": "public, max-age=60" } });
  } catch (error) {
    console.error("Status check failed.", error);
    // If the database cannot be reached, that is the status.
    return NextResponse.json(
      { overall: "down", components: [{ id: "app", name: "Website and app", state: "degraded", note: "Our database cannot be reached right now. We are working on it." }], notices: [], checkedAt: new Date().toISOString() },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
