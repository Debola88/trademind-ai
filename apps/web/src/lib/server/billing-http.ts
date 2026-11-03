import { NextRequest, NextResponse } from "next/server";
import type { FlowResult } from "./account-flows";
import type { BillingUser } from "./billing-flows";
import { readJson, requireUser } from "./http";

/** Runs a signed-in billing action and turns its result (or an unexpected failure) into a response. */
export async function runBillingFlow(
  request: NextRequest,
  flow: (user: BillingUser, body: unknown) => Promise<FlowResult>,
  unavailable: string,
  options: { readBody: boolean },
) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  let body: unknown = null;
  if (options.readBody) {
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    body = parsed.body;
  }
  try {
    const result = await flow(auth.user, body);
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error(unavailable, error);
    return NextResponse.json({ error: unavailable }, { status: 503 });
  }
}
