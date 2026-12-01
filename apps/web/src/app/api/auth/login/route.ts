import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@trademind/api/lib/market-data-store";
import {
  clearLoginAttempts,
  loginRateLimitKey,
  recordLoginAttempt,
} from "@trademind/api/lib/auth";
import { createSignInChallenge, isTwoFactorEnabled } from "@trademind/api/lib/two-factor/store";
import {
  hashPassword,
  verifyPassword,
} from "@trademind/api/lib/auth-password.mjs";
import { loginBlockReason } from "@trademind/api/lib/account-store";
import { clientIp, readJson } from "../../../../lib/server/http";
import { completeSignIn, twoFactorRequiredResponse } from "../../../../lib/server/sign-in";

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
    }>(
      `SELECT id, email, password_hash, email_verified_at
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
    if (await isTwoFactorEnabled(user.id)) {
      return twoFactorRequiredResponse(await createSignInChallenge(user.id, remember));
    }
    return await completeSignIn(request, user.id, remember);
  } catch (error) {
    console.error("Unable to authenticate user.", error);
    return NextResponse.json(
      { error: "Sign-in is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }
}
