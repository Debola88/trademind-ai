import { ADMIN_LIMITS, type PlanLimits } from "@trademind/shared/tester/entitlements";
import { can } from "@trademind/shared/permissions";
import type { AuthUser } from "./auth";
import { currentPlanLimits } from "./plan-settings";

// A user's plan is stored on their account. Billing (when it exists) will
// change that column; until then new signups are Free and only accounts the
// owner upgraded are Pro. An unrecognised plan falls back to Free.
export function getEntitlements(user: Pick<AuthUser, "plan"> & { role?: AuthUser["role"]; permissions?: string[] }): { planId: string; limits: PlanLimits } {
  // The owner, and staff who test users' strategies, have unlimited access whatever their plan.
  if (user.role === "superadmin" || (user.role && can({ role: user.role, permissions: user.permissions }, "strategies.copy"))) {
    return { planId: "pro", limits: ADMIN_LIMITS };
  }
  // The plan table includes any limits the owner changed in the admin console.
  const plans = currentPlanLimits();
  const planId = user.plan === "pro" ? "pro" : "free";
  return { planId, limits: plans[planId] };
}
