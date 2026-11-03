import { recordLoginAttempt } from "@trademind/api/lib/auth";
import { hashPassword } from "@trademind/api/lib/auth-password.mjs";
import {
  checkPassword,
  createAccount,
  findAccountByEmail,
  issueToken,
  normalizeEmail,
  rateLimitKey,
  reactivateAccount,
  resetPassword,
  verifyEmail,
} from "@trademind/api/lib/account-store";
import { TERMS_VERSION } from "@trademind/shared/legal";
import {
  buildLink,
  passwordResetEmail,
  reactivationEmail,
  sendEmail,
  verificationEmail,
  type EmailMessage,
} from "@trademind/api/lib/email";

// The account flows (signup, email verification, password reset) as plain
// functions of (input, dependencies). The route files are thin wrappers, which
// keeps every branch testable without a database or a mail service.
//
// Two rules apply throughout:
//  - Answers never reveal whether an email address has an account: the same
//    response comes back either way, and failures to send mail are logged,
//    not reported.
//  - Everything is rate limited, by caller address and (for anything that
//    sends mail) by the target address, so the endpoints cannot be used to
//    flood someone's inbox.

export type FlowResult = { status: number; body: Record<string, unknown> };

export type AccountDeps = {
  signupEnabled: () => boolean;
  hashPassword: (password: string) => Promise<string>;
  createAccount: typeof createAccount;
  findAccountByEmail: typeof findAccountByEmail;
  issueToken: typeof issueToken;
  verifyEmail: typeof verifyEmail;
  resetPassword: typeof resetPassword;
  reactivateAccount: typeof reactivateAccount;
  recordAttempt: (key: string) => Promise<number>;
  sendEmail: (message: EmailMessage) => Promise<unknown>;
  buildLink: (path: string, token: string) => string;
  logError: (message: string, error: unknown) => void;
};

export const realAccountDeps: AccountDeps = {
  signupEnabled: () => process.env.PUBLIC_SIGNUP_ENABLED === "true",
  hashPassword,
  createAccount,
  findAccountByEmail,
  issueToken,
  verifyEmail,
  resetPassword,
  reactivateAccount,
  recordAttempt: recordLoginAttempt,
  sendEmail,
  buildLink,
  logError: (message, error) => console.error(message, error),
};

const GENERIC_SIGNUP =
  "If that address can be registered, a confirmation email is on its way. Check your inbox and spam folder.";
const GENERIC_RESEND =
  "If that address has an account waiting for confirmation, a new email is on its way.";
const GENERIC_REACTIVATE =
  "If that address belongs to a deactivated account, an email to reactivate it is on its way.";
const GENERIC_FORGOT =
  "If that address has an account, a password reset email is on its way.";
const BAD_LINK = "This link is invalid or has expired. Request a new one.";

const tooMany = (): FlowResult => ({
  status: 429,
  body: { error: "Too many attempts. Wait 15 minutes and try again." },
});

const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

/** Sends an email, logging (never reporting) a failure so the answer stays the same. */
async function sendQuietly(deps: AccountDeps, message: EmailMessage) {
  try {
    await deps.sendEmail(message);
  } catch (error) {
    deps.logError("Account email could not be sent.", error);
  }
}

export async function signupFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps): Promise<FlowResult> {
  if (!deps.signupEnabled()) {
    return { status: 403, body: { error: "Sign-ups are not open yet." } };
  }
  const input = asObject(body);
  const email = normalizeEmail(input.email);
  if (!email) return { status: 400, body: { error: "Enter a valid email address." } };
  const passwordProblem = checkPassword(input.password, email);
  if (passwordProblem) return { status: 400, body: { error: passwordProblem } };
  if (input.acceptTerms !== true) {
    return { status: 400, body: { error: "Accept the Terms of Service and Privacy Policy to create an account." } };
  }
  if ((await deps.recordAttempt(rateLimitKey("signup", ip))) > 5) return tooMany();

  // Hash first so the work done is the same whether or not the email is taken.
  const passwordHash = await deps.hashPassword(input.password as string);
  // Record which version of the Terms and Privacy Policy was accepted.
  const created = await deps.createAccount(email, passwordHash, TERMS_VERSION);
  if (created) {
    const token = await deps.issueToken(created.id, "verify_email");
    await sendQuietly(deps, verificationEmail(email, deps.buildLink("/verify-email", token)));
  }
  return { status: 200, body: { success: true, message: GENERIC_SIGNUP } };
}

export async function verifyEmailFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps): Promise<FlowResult> {
  if ((await deps.recordAttempt(rateLimitKey("verify", ip))) > 20) return tooMany();
  const ok = await deps.verifyEmail(asObject(body).token);
  return ok
    ? { status: 200, body: { success: true } }
    : { status: 400, body: { error: BAD_LINK } };
}

/** Shared by "resend confirmation" and "forgot password": both mail a link to a known account. */
async function mailLinkFlow(
  scope: "resend" | "forgot" | "reactivate",
  body: unknown,
  ip: string,
  deps: AccountDeps,
  wants: (account: { emailVerifiedAt: Date | null; isActive: boolean; deactivatedAt: Date | null }) => boolean,
  send: (email: string, token: string) => EmailMessage,
  purpose: "verify_email" | "reset_password" | "reactivate_account",
  generic: string,
): Promise<FlowResult> {
  const email = normalizeEmail(asObject(body).email);
  if (!email) return { status: 400, body: { error: "Enter a valid email address." } };
  if ((await deps.recordAttempt(rateLimitKey(`${scope}-ip`, ip))) > 5) return tooMany();
  // A separate limit per target address stops someone using this to flood a
  // victim's inbox; past it the answer is unchanged but nothing is sent.
  if ((await deps.recordAttempt(rateLimitKey(`${scope}-email`, email))) > 3) {
    return { status: 200, body: { success: true, message: generic } };
  }
  const account = await deps.findAccountByEmail(email);
  if (account && wants(account)) {
    const token = await deps.issueToken(account.id, purpose);
    await sendQuietly(deps, send(email, token));
  }
  return { status: 200, body: { success: true, message: generic } };
}

export function resendVerificationFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps) {
  return mailLinkFlow(
    "resend",
    body,
    ip,
    deps,
    (account) => account.isActive && account.emailVerifiedAt === null,
    (email, token) => verificationEmail(email, deps.buildLink("/verify-email", token)),
    "verify_email",
    GENERIC_RESEND,
  );
}

export function forgotPasswordFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps) {
  return mailLinkFlow(
    "forgot",
    body,
    ip,
    deps,
    (account) => account.isActive,
    (email, token) => passwordResetEmail(email, deps.buildLink("/reset-password", token)),
    "reset_password",
    GENERIC_FORGOT,
  );
}

export async function resetPasswordFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps): Promise<FlowResult> {
  const input = asObject(body);
  const passwordProblem = checkPassword(input.password);
  if (passwordProblem) return { status: 400, body: { error: passwordProblem } };
  if ((await deps.recordAttempt(rateLimitKey("reset", ip))) > 20) return tooMany();
  const passwordHash = await deps.hashPassword(input.password as string);
  const ok = await deps.resetPassword(input.token, passwordHash);
  return ok
    ? { status: 200, body: { success: true } }
    : { status: 400, body: { error: BAD_LINK } };
}

/**
 * Mails a reactivation link to an account its owner deactivated. Accounts the
 * workspace owner disabled get nothing, and the answer is the same either way.
 */
export function requestReactivationFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps) {
  return mailLinkFlow(
    "reactivate",
    body,
    ip,
    deps,
    (account) => !account.isActive && account.deactivatedAt !== null,
    (email, token) => reactivationEmail(email, deps.buildLink("/reactivate", token)),
    "reactivate_account",
    GENERIC_REACTIVATE,
  );
}

export async function reactivateFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps): Promise<FlowResult> {
  if ((await deps.recordAttempt(rateLimitKey("reactivate", ip))) > 20) return tooMany();
  const ok = await deps.reactivateAccount(asObject(body).token);
  return ok
    ? { status: 200, body: { success: true } }
    : { status: 400, body: { error: BAD_LINK } };
}
