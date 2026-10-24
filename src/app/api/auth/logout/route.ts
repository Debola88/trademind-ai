import { NextRequest, NextResponse } from "next/server";
import {
  authCookieName,
  revokeAuthSession,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await revokeAuthSession(request.cookies.get(authCookieName)?.value);
    const response = NextResponse.json({ success: true });
    response.cookies.set(authCookieName, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    console.error("Unable to sign out user.", error);
    return NextResponse.json(
      { error: "Sign-out is temporarily unavailable." },
      { status: 503 },
    );
  }
}
