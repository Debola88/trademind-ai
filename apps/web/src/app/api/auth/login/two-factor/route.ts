import { NextResponse, type NextRequest } from "next/server";
import { finishSignInChallenge } from "@trademind/api/lib/two-factor/store";
import { readJson } from "../../../../../lib/server/http";
import { completeSignIn, TWO_FACTOR_COOKIE } from "../../../../../lib/server/sign-in";
import { signInCodeFlow } from "../../../../../lib/server/two-factor-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const challengeToken = request.cookies.get(TWO_FACTOR_COOKIE)?.value;

  try {
    const result = await signInCodeFlow(challengeToken, parsed.body);
    if (!result.signIn || !challengeToken) {
      return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
    }
    await finishSignInChallenge(challengeToken);
    return completeSignIn(request, result.signIn.userId, result.signIn.remember);
  } catch (error) {
    console.error("Unable to complete two-step sign-in.", error);
    return NextResponse.json({ error: "Sign-in is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
