import { NextRequest, NextResponse } from "next/server";
import { completeRun, failRun } from "@trademind/api/lib/tester-store";
import { readJson, requireUser } from "../../../../../../lib/server/http";
import { badId, isUuid, testerErrorResponse } from "../../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The browser reports how its test ended: { report } on success or { error }
 * if it failed or was cancelled. The report is stored as reported; the server
 * does not recompute it.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body as { report?: unknown; error?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "A report or an error is required." }, { status: 400 });
  }
  try {
    if (typeof body.error === "string") {
      await failRun(auth.user.id, id, body.error);
      return NextResponse.json({ success: true });
    }
    await completeRun(auth.user.id, id, body.report);
    return NextResponse.json({ success: true });
  } catch (error) {
    return testerErrorResponse(error, "The report could not be saved.");
  }
}
