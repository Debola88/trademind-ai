import type { AuthUser } from "@trademind/api/lib/auth";
import { getPool } from "@trademind/api/lib/market-data-store";
import type { FlowResult } from "./account-flows";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How many variations of a saved strategy the user has tested: each distinct
 * set of rules, on each distinct set of markets and test length, that has a
 * finished test. Checks run by the service itself are not tries.
 */
export async function triesFlow(user: AuthUser, strategyId: string | null): Promise<FlowResult> {
  if (!strategyId || !UUID.test(strategyId)) return { status: 200, body: { tries: 1 } };
  const result = await getPool().query<{ tries: string }>(
    `SELECT COUNT(DISTINCT (r.version_id, r.pairs, COALESCE(r.settings->>'testDays', '')))::text AS tries
       FROM tester_runs AS r JOIN tester_strategy_versions AS v ON v.id = r.version_id
      WHERE r.user_id = $1 AND v.strategy_id = $2 AND r.status = 'completed' AND COALESCE(r.settings->>'check', '') = ''`,
    [user.id, strategyId],
  );
  return { status: 200, body: { tries: Math.max(1, Number(result.rows[0]?.tries ?? 1)) } };
}
