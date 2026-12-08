import { NextResponse, type NextRequest } from "next/server";
import { authCookieName, recordLoginAttempt, stampStepUp } from "@trademind/api/lib/auth";
import { rateLimitKey } from "@trademind/api/lib/account-store";
import { verifySecondFactor } from "@trademind/api/lib/two-factor/store";
import { isStaff } from "@trademind/shared/permissions";
import { readJson, requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * { code }: confirms the authenticator (or a backup) code again before a
 * sensitive admin action. Good for 10 minutes on this session.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  if (!isStaff(auth.user)) return NextResponse.json({ error: "This area is for CorraTrade staff." }, { status: 403 });
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const code = parsed.body && typeof parsed.body === "object" ? (parsed.body as { code?: unknown }).code : undefined;
  if (typeof code !== "string" || code.trim().length < 6 || code.length > 40) {
    return NextResponse.json({ error: "Enter the 6-digit code from your authenticator app." }, { status: 400 });
  }
  try {
    if ((await recordLoginAttempt(rateLimitKey("step-up", auth.user.id))) > 5) {
      return NextResponse.json({ error: "Too many attempts. Wait 15 minutes and try again." }, { status: 429 });
    }
    const ok = await verifySecondFactor(auth.user.id, code.trim(), new Date());
    if (!ok) return NextResponse.json({ error: "That code is not right. Try the newest one." }, { status: 403 });
    await stampStepUp(request.cookies.get(authCookieName)?.value);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Step-up check failed.", error);
    return NextResponse.json({ error: "The code could not be checked right now." }, { status: 503 });
  }
}
