import { NextRequest, NextResponse } from "next/server";
import type { FlowResult } from "./account-flows";
import { clientIp, readJson } from "./http";

/** Runs an account flow for a request and turns its result (or an unexpected failure) into a response. */
export async function runFlow(
  request: NextRequest,
  flow: (body: unknown, ip: string) => Promise<FlowResult>,
  unavailable: string,
) {
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await flow(parsed.body, clientIp(request));
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error(unavailable, error);
    return NextResponse.json({ error: unavailable }, { status: 503 });
  }
}
