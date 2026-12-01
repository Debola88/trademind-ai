import { NextResponse, type NextRequest } from "next/server";
import { readJson, requireUser } from "../../../../lib/server/http";
import { changeFlow, deploymentDetailFlow } from "../../../../lib/server/strategies-flows";
import { badId, isUuid, testerErrorResponse } from "../../../../lib/server/tester-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** A running strategy with its history, signals and paper trades. */
export async function GET(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  try {
    const result = await deploymentDetailFlow(auth.user, id);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return testerErrorResponse(error, "This strategy is temporarily unavailable.");
  }
}

/** { action: "pause" | "resume" | "stop" | "publish" | "set_instruments" | "set_mode", ... } */
export async function PATCH(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!isUuid(id)) return badId();
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await changeFlow(auth.user, id, parsed.body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return testerErrorResponse(error, "The change could not be saved.");
  }
}
