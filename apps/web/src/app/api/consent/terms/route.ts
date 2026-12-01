import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson, requireUser } from "../../../../lib/server/http";
import { acceptTermsFlow, termsFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = "The terms check is temporarily unavailable.";
const noStore = { "Cache-Control": "private, no-store" };

/** Whether the signed-in user has accepted the current Terms and Privacy Policy, and what changed. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await termsFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** Accepts the current versions: { termsVersion, privacyVersion } as shown to the user. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await acceptTermsFlow(auth.user, parsed.body, { ip: clientIp(request), userAgent: request.headers.get("user-agent") });
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
