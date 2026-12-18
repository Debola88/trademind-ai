import { recordLoginAttempt } from "@trademind/api/lib/auth";
import { LEGAL_UPDATED, PRIVACY_VERSION, TERMS_VERSION } from "@trademind/shared/brand";
import { recordConsent } from "@trademind/api/lib/consent/store";
import { hashPassword } from "@trademind/api/lib/auth-password.mjs";
import {
  checkPassword,
  createAccount,
  findAccountByEmail,
  issueToken,
  normalizeEmail,
  rateLimitKey,
  resetPassword,
  verifyEmail,
} from "@trademind/api/lib/account-store";
import { isDisposableEmail } from "@trademind/api/lib/disposable-email";
import { checkSignup, isFingerprint, recordSignup, type DeviceSignals } from "@trademind/api/lib/signup-guard";
import { joinWaitlist } from "@trademind/api/lib/waitlist-store";
import { verifyHuman } from "./bot-check";
import {
  buildLink,
  passwordResetEmail,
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
  recordAttempt: (key: string) => Promise<number>;
  sendEmail: (message: EmailMessage) => Promise<unknown>;
  buildLink: (path: string, token: string) => string;
  logError: (message: string, error: unknown) => void;
  /** Stores the terms acceptance and email choices made at signup. */
  recordConsent?: typeof recordConsent;
  /** The bot check (Cloudflare Turnstile); passes everything when it is not set up. */
  verifyHuman?: (token: unknown, ip: string) => Promise<boolean>;
  /** One account per device, the daily limit per network, and trial eligibility. */
  checkSignup?: typeof checkSignup;
  recordSignup?: typeof recordSignup;
};

/** The device a request came from: its long-lived device cookie. */
export type RequestDevice = { deviceId: string };

export const realAccountDeps: AccountDeps = {
  signupEnabled: () => process.env.PUBLIC_SIGNUP_ENABLED === "true",
  hashPassword,
  createAccount,
  findAccountByEmail,
  issueToken,
  verifyEmail,
  resetPassword,
  recordAttempt: recordLoginAttempt,
  sendEmail,
  buildLink,
  logError: (message, error) => console.error(message, error),
  recordConsent,
  verifyHuman,
  checkSignup,
  recordSignup,
};

/** The optional email boxes on the signup form; all start unticked. */
export const SIGNUP_EMAIL_CHOICES = ["tradeAlerts", "productUpdates", "marketing"] as const;
const CHOICE_KIND = { tradeAlerts: "trade_alerts", productUpdates: "product_updates", marketing: "marketing" } as const;

const GENERIC_SIGNUP =
  "If that address can be registered, a confirmation email is on its way. Check your inbox and spam folder.";
const GENERIC_RESEND =
  "If that address has an account waiting for confirmation, a new email is on its way.";
const GENERIC_FORGOT =
  "If that address has an account, a password reset email is on its way.";
const BAD_LINK = "This link is invalid or has expired. Request a new one.";

const NOT_HUMAN: FlowResult = { status: 400, body: { error: "Complete the check that you are human, then try again.", code: "BOT_CHECK" } };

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

export async function signupFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps, device?: RequestDevice): Promise<FlowResult> {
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
  if (deps.verifyHuman && !(await deps.verifyHuman(input.botToken, ip))) return NOT_HUMAN;
  if (isDisposableEmail(email)) {
    return { status: 400, body: { error: "Use a permanent email address. Temporary inbox services are not accepted." } };
  }

  // One account per device, a few per network a day. Checked before the email
  // address, so the answer never says whether an address is registered.
  let signals: DeviceSignals | null = null;
  let trialEligible = false;
  if (deps.checkSignup && device) {
    signals = { deviceId: device.deviceId, fingerprint: isFingerprint(input.device) ? input.device : null, ip };
    const check = await deps.checkSignup(signals);
    if (!check.allowed) {
      return check.reason === "device"
        ? { status: 403, body: { error: "This device already has a CorraTrade account. Sign in to it, or delete it in Settings before opening a new one.", code: "DEVICE_HAS_ACCOUNT" } }
        : { status: 429, body: { error: "Too many accounts have been opened from this internet connection today. Try again tomorrow.", code: "NETWORK_LIMIT" } };
    }
    trialEligible = check.trialEligible;
  }

  // Hash first so the work done is the same whether or not the email is taken.
  const passwordHash = await deps.hashPassword(input.password as string);
  const created = await deps.createAccount(email, passwordHash, {
    termsVersion: LEGAL_UPDATED,
    privacyVersion: LEGAL_UPDATED,
  });
  if (created) {
    if (signals && deps.recordSignup) await deps.recordSignup(created.id, signals, trialEligible);
    if (deps.recordConsent) {
      const evidence = { source: "signup", ip };
      await deps.recordConsent(created.id, "terms", { version: TERMS_VERSION, granted: true }, evidence);
      await deps.recordConsent(created.id, "privacy", { version: PRIVACY_VERSION, granted: true }, evidence);
      const emails = asObject(input.emails);
      for (const choice of SIGNUP_EMAIL_CHOICES) {
        await deps.recordConsent(created.id, CHOICE_KIND[choice], { version: 1, granted: emails[choice] === true }, evidence);
      }
    }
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
  scope: "resend" | "forgot",
  body: unknown,
  ip: string,
  deps: AccountDeps,
  wants: (account: { emailVerifiedAt: Date | null; isActive: boolean }) => boolean,
  send: (email: string, token: string) => EmailMessage,
  purpose: "verify_email" | "reset_password",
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

export async function forgotPasswordFlow(body: unknown, ip: string, deps: AccountDeps = realAccountDeps) {
  if (deps.verifyHuman && !(await deps.verifyHuman(asObject(body).botToken, ip))) return NOT_HUMAN;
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

const WAITLIST_THANKS = "You are on the list. We will email you when registration opens.";

/** Puts an address on the waitlist while registration is closed. The answer is the same for a new and a repeated address. */
export async function waitlistFlow(
  body: unknown,
  ip: string,
  deps: { recordAttempt: (key: string) => Promise<number>; verifyHuman?: AccountDeps["verifyHuman"]; join: (email: string) => Promise<boolean> } = {
    recordAttempt: recordLoginAttempt,
    verifyHuman,
    join: joinWaitlist,
  },
): Promise<FlowResult> {
  const input = asObject(body);
  const email = normalizeEmail(input.email);
  if (!email) return { status: 400, body: { error: "Enter a valid email address." } };
  if ((await deps.recordAttempt(rateLimitKey("waitlist", ip))) > 5) return tooMany();
  if (deps.verifyHuman && !(await deps.verifyHuman(input.botToken, ip))) return NOT_HUMAN;
  if (isDisposableEmail(email)) return { status: 400, body: { error: "Use an email address you read regularly." } };
  await deps.join(email);
  return { status: 200, body: { success: true, message: WAITLIST_THANKS } };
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
