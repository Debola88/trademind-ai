import { verifyPassword } from "@trademind/api/lib/auth-password.mjs";
import { getPool } from "@trademind/api/lib/market-data-store";
import { otpauthUri } from "@trademind/api/lib/two-factor/totp";
import {
  beginEnrollment,
  confirmEnrollment,
  disableTwoFactor,
  getTwoFactorStatus,
  useSignInChallenge,
  verifySecondFactor,
} from "@trademind/api/lib/two-factor/store";
import { BRAND_NAME } from "@trademind/shared/brand";
import type { FlowResult } from "./account-flows";

// Two-step sign-in as plain functions of (input, dependencies), like
// account-flows.ts. Routes only parse the request and set cookies.

export type TwoFactorDeps = {
  now: () => Date;
  getStatus: typeof getTwoFactorStatus;
  beginEnrollment: typeof beginEnrollment;
  confirmEnrollment: (userId: string, code: string, now: Date) => ReturnType<typeof confirmEnrollment>;
  disable: typeof disableTwoFactor;
  verifySecondFactor: typeof verifySecondFactor;
  useChallenge: typeof useSignInChallenge;
  passwordMatches: (userId: string, password: string) => Promise<boolean>;
};

export const realTwoFactorDeps: TwoFactorDeps = {
  now: () => new Date(),
  getStatus: getTwoFactorStatus,
  beginEnrollment,
  confirmEnrollment: (userId, code, now) => confirmEnrollment(userId, code, now),
  disable: disableTwoFactor,
  verifySecondFactor,
  useChallenge: useSignInChallenge,
  async passwordMatches(userId, password) {
    const result = await getPool().query<{ password_hash: string }>("SELECT password_hash FROM auth_users WHERE id = $1", [userId]);
    const hash = result.rows[0]?.password_hash;
    return hash ? verifyPassword(password, hash) : false;
  },
};

type Account = { id: string; email: string };

const field = (body: unknown, name: string) => {
  const value = body && typeof body === "object" ? (body as Record<string, unknown>)[name] : undefined;
  return typeof value === "string" ? value.trim() : "";
};

const WRONG_CODE = "That code is not right. Check your authenticator app and try again.";

export async function statusFlow(user: Account, deps = realTwoFactorDeps): Promise<FlowResult> {
  const status = await deps.getStatus(user.id);
  return { status: 200, body: { enabled: status.enabled, enabledAt: status.enabledAt, recoveryCodesLeft: status.recoveryCodesLeft } };
}

export async function setupFlow(user: Account, deps = realTwoFactorDeps): Promise<FlowResult> {
  const status = await deps.getStatus(user.id);
  if (status.enabled) return { status: 409, body: { error: "Two-step sign-in is already on. Turn it off first to move it to a new device." } };
  const { secret } = await deps.beginEnrollment(user.id);
  return { status: 200, body: { secret, otpauthUri: otpauthUri({ secret, accountName: user.email, issuer: BRAND_NAME }) } };
}

export async function enableFlow(user: Account, body: unknown, deps = realTwoFactorDeps): Promise<FlowResult> {
  const code = field(body, "code");
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return { status: 400, body: { error: "Enter the 6-digit code from your authenticator app." } };
  const result = await deps.confirmEnrollment(user.id, code, deps.now());
  if (!result) return { status: 400, body: { error: WRONG_CODE } };
  return { status: 200, body: { enabled: true, recoveryCodes: result.recoveryCodes } };
}

export async function disableFlow(user: Account, body: unknown, deps = realTwoFactorDeps): Promise<FlowResult> {
  const password = field(body, "password");
  const code = field(body, "code");
  if (!password || !code) return { status: 400, body: { error: "Enter your password and a current code to turn two-step sign-in off." } };
  if (!(await deps.passwordMatches(user.id, password))) return { status: 400, body: { error: "Your password is incorrect." } };
  if (!(await deps.verifySecondFactor(user.id, code, deps.now()))) return { status: 400, body: { error: WRONG_CODE } };
  await deps.disable(user.id);
  return { status: 200, body: { enabled: false } };
}

/**
 * Second step of sign-in. On success returns who signed in; the route opens
 * the session. Accepts an authenticator code or a backup code.
 */
export async function signInCodeFlow(
  challengeToken: string | undefined,
  body: unknown,
  deps = realTwoFactorDeps,
): Promise<FlowResult & { signIn?: { userId: string; remember: boolean } }> {
  const code = field(body, "code");
  if (!code) return { status: 400, body: { error: "Enter the code from your authenticator app, or a backup code." } };
  const challenge = await deps.useChallenge(challengeToken);
  if (!challenge) {
    return { status: 401, body: { error: "This sign-in has expired or had too many attempts. Start again with your password.", code: "CHALLENGE_EXPIRED" } };
  }
  const method = await deps.verifySecondFactor(challenge.userId, code, deps.now());
  if (!method) return { status: 400, body: { error: WRONG_CODE } };
  return { status: 200, body: { success: true, method }, signIn: challenge };
}
