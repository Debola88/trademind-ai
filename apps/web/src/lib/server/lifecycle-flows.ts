import {
  countOtherActiveAdmins,
  deactivateAccount,
  getPasswordHash,
  rateLimitKey,
} from "@trademind/api/lib/account-store";
import { recordLoginAttempt } from "@trademind/api/lib/auth";
import { verifyPassword } from "@trademind/api/lib/auth-password.mjs";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { hasEntitledSubscription } from "@trademind/api/lib/billing/store";
import type { FlowResult } from "./account-flows";

// Deactivating your own account, as a plain function of (user, input,
// dependencies) so each refusal can be tested without a database.

export type LifecycleUser = { id: string; email: string; role: "user" | "admin" };

export type LifecycleDeps = {
  getPasswordHash: typeof getPasswordHash;
  verifyPassword: (password: string, hash: string) => Promise<boolean>;
  countOtherActiveAdmins: typeof countOtherActiveAdmins;
  deactivateAccount: typeof deactivateAccount;
  hasPaidSubscription: (userId: string) => Promise<boolean>;
  recordAttempt: (key: string) => Promise<number>;
};

export const realLifecycleDeps: LifecycleDeps = {
  getPasswordHash,
  verifyPassword,
  countOtherActiveAdmins,
  deactivateAccount,
  // The billing tables only exist once billing is switched on.
  hasPaidSubscription: async (userId) => (billingEnabled() ? hasEntitledSubscription(userId) : false),
  recordAttempt: recordLoginAttempt,
};

/**
 * Deactivates the signed-in user's account after they confirm their password.
 * It ends every session and blocks sign-in; nothing is deleted, and the owner
 * can bring the account back from an emailed link.
 */
export async function deactivateFlow(
  user: LifecycleUser,
  body: unknown,
  deps: LifecycleDeps = realLifecycleDeps,
): Promise<FlowResult> {
  const password =
    body !== null && typeof body === "object" ? (body as { password?: unknown }).password : undefined;
  if (typeof password !== "string" || password.length === 0 || password.length > 256) {
    return { status: 400, body: { error: "Enter your password to confirm." } };
  }
  // Counted before the password is checked, so guessing is limited too.
  if ((await deps.recordAttempt(rateLimitKey("deactivate", user.id))) > 5) {
    return { status: 429, body: { error: "Too many attempts. Wait 15 minutes and try again." } };
  }
  const hash = await deps.getPasswordHash(user.id);
  if (!hash) return { status: 404, body: { error: "This account could not be found." } };
  if (!(await deps.verifyPassword(password, hash))) {
    return { status: 403, body: { error: "That password is not correct." } };
  }
  if (await deps.hasPaidSubscription(user.id)) {
    return {
      status: 409,
      body: { error: "Cancel your subscription first, so you are not charged for an account you cannot use." },
    };
  }
  if (user.role === "admin" && (await deps.countOtherActiveAdmins(user.id)) === 0) {
    return {
      status: 409,
      body: { error: "You are the only administrator. Make someone else an administrator before deactivating your account." },
    };
  }
  if (!(await deps.deactivateAccount(user.id))) {
    return { status: 409, body: { error: "This account is already deactivated." } };
  }
  return {
    status: 200,
    body: {
      success: true,
      message: "Your account is deactivated and you have been signed out. You can reactivate it any time from an email we send you.",
    },
  };
}
