import {
  getPlanLimits,
  PLAN_IDS,
  type PlanLimits,
} from "@trademind/shared/tester/entitlements";
import type { AuthUser } from "./auth";

// Until billing exists (Phase 4) there is no subscription to read, and every
// account is invite-only, so everyone gets the plan named by TESTER_DEFAULT_PLAN
// (default "pro"). Open public signup only after this reads a real subscription,
// or set TESTER_DEFAULT_PLAN=free first.
export function resolvePlanId(): string {
  const configured = process.env.TESTER_DEFAULT_PLAN;
  return configured && PLAN_IDS.includes(configured) ? configured : "pro";
}

export function getEntitlements(_user: AuthUser): { planId: string; limits: PlanLimits } {
  const planId = resolvePlanId();
  return { planId, limits: getPlanLimits(planId) };
}
