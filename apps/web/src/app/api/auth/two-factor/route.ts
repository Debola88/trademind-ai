import { NextResponse, type NextRequest } from "next/server";
import { disableFlow, enableFlow, setupFlow, statusFlow } from "../../../../lib/server/two-factor-flows";
import { readJson, requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = "Two-step sign-in settings are temporarily unavailable. Try again shortly.";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await statusFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** { action: "setup" } | { action: "enable", code } | { action: "disable", password, code } */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;

  const action = (parsed.body as { action?: unknown } | null)?.action;
  try {
    const result =
      action === "setup" ? await setupFlow(auth.user)
      : action === "enable" ? await enableFlow(auth.user, parsed.body)
      : action === "disable" ? await disableFlow(auth.user, parsed.body)
      : { status: 400, body: { error: "Unknown action." } };
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
