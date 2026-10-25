import { NextRequest, NextResponse } from "next/server";
import {
  authCookieName,
  revokeAuthSession,
} from "@trademind/api/lib/auth";
import { clearCookie } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await revokeAuthSession(request.cookies.get(authCookieName)?.value);
    const response = NextResponse.json({ success: true });
    clearCookie(response, authCookieName);
    return response;
  } catch (error) {
    console.error("Unable to sign out user.", error);
    return NextResponse.json(
      { error: "Sign-out is temporarily unavailable." },
      { status: 503 },
    );
  }
}
