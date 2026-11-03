import { NextRequest, NextResponse } from "next/server";
import {
  authCookieName,
  getAuthenticatedUser,
} from "@trademind/api/lib/auth";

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
      { user: { email: user.email, role: user.role, plan: user.plan } },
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
