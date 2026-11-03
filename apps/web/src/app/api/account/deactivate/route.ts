import { NextRequest, NextResponse } from "next/server";
import { authCookieName } from "@trademind/api/lib/auth";
import { deactivateFlow } from "../../../../lib/server/lifecycle-flows";
import { clearCookie, readJson, requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Deactivates the signed-in user's own account after they confirm their password. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await deactivateFlow(auth.user, parsed.body);
    const response = NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "private, no-store" },
    });
    // Every session is already gone from the database; drop the cookie too.
    if (result.status === 200) clearCookie(response, authCookieName);
    return response;
  } catch (error) {
    console.error("Unable to deactivate the account.", error);
    return NextResponse.json({ error: "This is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
