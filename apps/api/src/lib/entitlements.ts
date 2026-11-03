import { getPlanLimits, type PlanLimits } from "@trademind/shared/tester/entitlements";
import type { AuthUser } from "./auth";

// A user's plan is stored on their account. Billing (when it exists) will
// change that column; until then new signups are Free and only accounts the
// owner upgraded are Pro. An unrecognised plan falls back to Free.
export function getEntitlements(user: Pick<AuthUser, "plan">): { planId: string; limits: PlanLimits } {
  const limits = getPlanLimits(user.plan);
  return { planId: limits === getPlanLimits("free") ? "free" : user.plan, limits };
}
