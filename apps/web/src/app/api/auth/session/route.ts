import { NextRequest, NextResponse } from "next/server";
import { telegramEnabled } from "@trademind/api/lib/telegram/config";
import {
  authCookieName,
  getAuthenticatedUser,
} from "@trademind/api/lib/auth";
import { isEnabled } from "@trademind/shared/flags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(
      request.cookies.get(authCookieName)?.value,
    );
    if (!user) {
      return NextResponse.json(
        { error: "Sign in is required." },
        { status: 401 },
      );
    }
    return NextResponse.json(
      {
        user: { email: user.email, role: user.role, plan: user.plan, trialEndsAt: user.trialEndsAt ?? null },
        // Read on the server, so the browser sees the deployment's real switches.
        features: { cfd: isEnabled("cfd"), community: isEnabled("community"), nlStrategy: isEnabled("nlStrategy"), aiReviews: isEnabled("aiReviews"), telegram: telegramEnabled() },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to read authenticated user session.", error);
    return NextResponse.json(
      { error: "Authentication is temporarily unavailable." },
      { status: 503 },
    );
  }
}
