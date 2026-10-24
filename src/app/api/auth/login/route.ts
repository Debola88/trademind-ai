import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/lib/market-data-store";
import {
  authCookieName,
  clearLoginAttempts,
  createAuthSession,
  legacyPaperSessionId,
  loginRateLimitKey,
  recordLoginAttempt,
} from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/auth-password.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dummyPasswordHash = hashPassword("invalid-login-sentinel");

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const remember = input.remember === true;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length === 0 ||
    password.length > 256
  ) {
    return NextResponse.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const ip =
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "unknown";
  const rateKey = loginRateLimitKey(email, ip);

  try {
    const attempts = await recordLoginAttempt(rateKey);
    if (attempts > 10) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Wait 15 minutes and try again." },
        { status: 429 },
      );
    }

    const result = await getPool().query<{
      id: string;
      email: string;
      password_hash: string;
    }>(
      `SELECT id, email, password_hash
       FROM auth_users
       WHERE email = $1 AND is_active = true
       LIMIT 1`,
      [email],
    );
    const user = result.rows[0];
    const passwordMatches = await verifyPassword(
      password,
      user?.password_hash ?? (await dummyPasswordHash),
    );
    if (!user || !passwordMatches) {
      return NextResponse.json(
        { error: "Email or password is incorrect." },
        { status: 401 },
      );
    }

    await clearLoginAttempts(rateKey);
    const previousPaperSession = legacyPaperSessionId(
      request.cookies.get("trademind-paper-session")?.value,
    );
    if (previousPaperSession) {
      await getPool().query(
        "UPDATE paper_trades SET session_id = $1 WHERE session_id = $2",
        [user.id, previousPaperSession],
      );
    }
    const session = await createAuthSession(user.id, remember);
    const response = NextResponse.json({ success: true });
    response.cookies.set(authCookieName, session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: session.maxAgeSeconds,
    });
    response.cookies.set("trademind-paper-session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    console.error("Unable to authenticate user.", error);
    return NextResponse.json(
      { error: "Sign-in is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }
}
