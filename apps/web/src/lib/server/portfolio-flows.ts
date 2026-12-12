import type { AuthUser } from "@trademind/api/lib/auth";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { latestTestedStrategies, type TestedStrategy } from "@trademind/api/lib/tester-store";
import type { FlowResult } from "./account-flows";

export type PortfolioDeps = { tested: (userId: string) => Promise<TestedStrategy[]> };
const realDeps: PortfolioDeps = { tested: (userId) => latestTestedStrategies(userId) };

/**
 * Portfolio Lab's data: each saved strategy's latest finished test with its
 * trades. The combining and the sizing advice run in the browser. Pro only.
 */
export async function portfolioStrategiesFlow(user: AuthUser, deps: PortfolioDeps = realDeps): Promise<FlowResult> {
  if (!getEntitlements(user).limits.portfolioLab) {
    return { status: 403, body: { error: "Portfolio Lab is part of the Pro plan.", code: "PRO_FEATURE" } };
  }
  return { status: 200, body: { strategies: await deps.tested(user.id) } };
}
