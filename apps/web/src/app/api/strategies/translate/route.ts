import { NextResponse, type NextRequest } from "next/server";
import { readJson, requireUser } from "../../../../lib/server/http";
import { translateFlow } from "../../../../lib/server/nl-strategy-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** { text, existingDefinition? } → rules, assumptions, questions and what cannot be tested. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await translateFlow(auth.user, parsed.body);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Strategy translation failed.", error);
    return NextResponse.json({ error: "The translation is temporarily unavailable. Try again shortly." }, { status: 503 });
  }
}
