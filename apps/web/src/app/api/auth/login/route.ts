import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@trademind/api/lib/market-data-store";
import {
  authCookieName,
  clearLoginAttempts,
  createAuthSession,
  legacyPaperSessionId,
  loginRateLimitKey,
  recordLoginAttempt,
} from "@trademind/api/lib/auth";
import {
  hashPassword,
  verifyPassword,
} from "@trademind/api/lib/auth-password.mjs";
import { inactiveReason, loginBlockReason } from "@trademind/api/lib/account-store";
import { clearCookie, clientIp, readJson } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dummyPasswordHash = hashPassword("invalid-login-sentinel");

export async function POST(request: NextRequest) {
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  if (!parsed.body || typeof parsed.body !== "object") {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 },
    );
  }

  const input = parsed.body as Record<string, unknown>;
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const remember = input.remember === true;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length === 0 ||
    password.length > 256
  ) {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 },
    );
  }

  const ip = clientIp(request);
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
      email_verified_at: Date | null;
      is_active: boolean;
      deactivated_at: Date | null;
    }>(
      `SELECT id, email, password_hash, email_verified_at, is_active, deactivated_at
       FROM auth_users
       WHERE email = $1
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

    // The password was right, but the account is switched off. One the owner
    // deactivated can be brought back by them; one the workspace owner disabled
    // looks exactly like a wrong password, so it reveals nothing.
    const inactive = inactiveReason(user);
    if (inactive === "ACCOUNT_DISABLED") {
      return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    }
    if (inactive === "ACCOUNT_DEACTIVATED") {
      return NextResponse.json(
        {
          error: "This account is deactivated. You can reactivate it from a link we email you.",
          code: "ACCOUNT_DEACTIVATED",
        },
        { status: 403 },
      );
    }

    // The password was right, but the address has not been confirmed yet.
    if (loginBlockReason(user) === "EMAIL_NOT_VERIFIED") {
      return NextResponse.json(
        {
          error: "Confirm your email address first. Check your inbox, or request a new confirmation email.",
          code: "EMAIL_NOT_VERIFIED",
        },
        { status: 403 },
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
    clearCookie(response, "trademind-paper-session");
    return response;
  } catch (error) {
    console.error("Unable to authenticate user.", error);
    return NextResponse.json(
      { error: "Sign-in is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }
}
