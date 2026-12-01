import { NextResponse, type NextRequest } from "next/server";
import { authCookieName, createAuthSession, legacyPaperSessionId } from "@trademind/api/lib/auth";
import { getPool } from "@trademind/api/lib/market-data-store";
import { recordSignInDevice } from "@trademind/api/lib/signup-guard";
import { clearCookie, clientIp } from "./http";
import { requestDevice, setDeviceCookie } from "./device";

export const TWO_FACTOR_COOKIE = "trademind-2fa-challenge";

const cookieBase = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/**
 * The last step of every successful sign-in (password only, or password and
 * code): moves any pre-account paper trades over, opens the session and sets
 * its cookie, and ties the device to the account.
 */
export async function completeSignIn(request: NextRequest, userId: string, remember: boolean) {
  const previousPaperSession = legacyPaperSessionId(request.cookies.get("trademind-paper-session")?.value);
  if (previousPaperSession) {
    await getPool().query("UPDATE paper_trades SET session_id = $1 WHERE session_id = $2", [userId, previousPaperSession]);
  }
  const session = await createAuthSession(userId, remember);
  // The device is now tied to this account, so it cannot open another one.
  const device = requestDevice(request);
  try {
    await recordSignInDevice(userId, { deviceId: device.deviceId, ip: clientIp(request) });
  } catch (error) {
    console.error("The sign-in device could not be recorded.", error);
  }
  const response = NextResponse.json({ success: true });
  setDeviceCookie(response, device.deviceId);
  response.cookies.set(authCookieName, session.token, { ...cookieBase, maxAge: session.maxAgeSeconds });
  clearCookie(response, "trademind-paper-session");
  clearCookie(response, TWO_FACTOR_COOKIE);
  return response;
}

/** The password was right and the account uses two-step sign-in: ask for the code. */
export function twoFactorRequiredResponse(challenge: { token: string; maxAgeSeconds: number }) {
  const response = NextResponse.json({ twoFactorRequired: true });
  response.cookies.set(TWO_FACTOR_COOKIE, challenge.token, { ...cookieBase, maxAge: challenge.maxAgeSeconds });
  return response;
}
