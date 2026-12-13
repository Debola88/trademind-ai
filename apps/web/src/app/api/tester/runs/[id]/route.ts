import { NextRequest, NextResponse } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { withProLock } from "../../../../../lib/server/pro-lock";
import { getRun } from "@trademind/api/lib/tester-store";
import { requireUser } from "../../../../../lib/server/http";
import { badId, isUuid, testerErrorResponse } from "../../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One past test with its stored report and the exact rules that produced it. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    const run = await getRun(auth.user.id, id);
    if (!run) return NextResponse.json({ error: "Test not found." }, { status: 404 });
    // The report stays viewable; a Pro-only preset's rules are withheld without Pro.
    return NextResponse.json({ run: withProLock(run, getEntitlements(auth.user).planId) });
  } catch (error) {
    return testerErrorResponse(error, "The test is temporarily unavailable.");
  }
}
