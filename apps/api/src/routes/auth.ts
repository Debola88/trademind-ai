import { Router } from "express";
import { getPool } from "../lib/market-data-store";
import {
  authCookieName,
  clearLoginAttempts,
  createAuthSession,
  getAuthenticatedUser,
  legacyPaperSessionId,
  loginRateLimitKey,
  recordLoginAttempt,
  revokeAuthSession,
} from "../lib/auth";
import { hashPassword, verifyPassword } from "../lib/auth-password.mjs";
import { clearCookie, readCookie, sendError, setAuthCookie } from "../lib/http";

export const authRouter = Router();
const dummyPasswordHash = hashPassword("invalid-login-sentinel");

authRouter.post("/login", async (request, response) => {
  const body: unknown = request.body;
  if (!body || typeof body !== "object") {
    sendError(response, 400, "Enter your email and password.");
    return;
  }

  const input = body as Record<string, unknown>;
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
    sendError(response, 400, "Enter your email and password.");
    return;
  }

  const rateKey = loginRateLimitKey(
    email,
    request.ip ?? request.socket.remoteAddress ?? "unknown",
  );
  try {
    const attempts = await recordLoginAttempt(rateKey);
    if (attempts > 10) {
      sendError(
        response,
        429,
        "Too many sign-in attempts. Wait 15 minutes and try again.",
      );
      return;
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
    const encodedHash = user?.password_hash;
    const passwordMatches = await verifyPassword(
      password,
      encodedHash ?? (await dummyPasswordHash),
    );

    if (!user || !passwordMatches) {
      sendError(response, 401, "Email or password is incorrect.");
      return;
    }

    await clearLoginAttempts(rateKey);
    const oldPaperSession = legacyPaperSessionId(
      readCookie(request, "trademind-paper-session"),
    );
    if (oldPaperSession) {
      await getPool().query(
        "UPDATE paper_trades SET session_id = $1 WHERE session_id = $2",
        [user.id, oldPaperSession],
      );
    }

    const session = await createAuthSession(user.id, remember);
    setAuthCookie(response, session.token, session.maxAgeSeconds);
    clearCookie(response, "trademind-paper-session");
    response.json({ success: true });
  } catch (error) {
    console.error("Unable to authenticate user.", error);
    sendError(
      response,
      503,
      "Sign-in is temporarily unavailable. Please try again.",
    );
  }
});

authRouter.post("/logout", async (request, response) => {
  try {
    await revokeAuthSession(readCookie(request, authCookieName));
    clearCookie(response, authCookieName);
    response.json({ success: true });
  } catch (error) {
    console.error("Unable to sign out user.", error);
    sendError(response, 503, "Sign-out is temporarily unavailable.");
  }
});

authRouter.get("/session", async (request, response) => {
  try {
    const user = await getAuthenticatedUser(
      readCookie(request, authCookieName),
    );
    if (!user) {
      sendError(response, 401, "Sign in is required.");
      return;
    }
    response.setHeader("Cache-Control", "private, no-store");
    response.json({ user: { email: user.email } });
  } catch (error) {
    console.error("Unable to read authenticated user session.", error);
    sendError(response, 503, "Authentication is temporarily unavailable.");
  }
});
