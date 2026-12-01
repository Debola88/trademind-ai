import { NextResponse, type NextRequest } from "next/server";
import type { AuthUser } from "@trademind/api/lib/auth";
import type { FlowResult } from "./account-flows";
import { readJson, requireUser } from "./http";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * The shape of most signed-in API routes: check the session, optionally read
 * the JSON body, run a flow, answer with its status. Unexpected errors are
 * logged and answered with `unavailable`.
 */
export async function userRoute(
  request: NextRequest,
  run: (user: AuthUser, body: unknown) => Promise<FlowResult>,
  { unavailable, readBody = false }: { unavailable: string; readBody?: boolean },
) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  let body: unknown;
  if (readBody) {
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    body = parsed.body;
  }
  try {
    const result = await run(auth.user, body);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(unavailable, error);
    return NextResponse.json({ error: unavailable }, { status: 503 });
  }
}
