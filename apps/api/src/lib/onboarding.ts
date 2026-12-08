// Onboarding: where one person is on the way from signing up to a running
// strategy, and (for the admin console) how many new people reach each step.

import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";
import { paidSubscriptionSql } from "./billing/entitlement";

type Db = Pick<PoolClient, "query">;

export type OnboardingProgress = {
  username: boolean;
  strategy: boolean;
  tested: boolean;
  running: boolean;
  practiceBroker: boolean;
  twoStep: boolean;
};

/** One user's progress, read from what they have actually done. */
export async function onboardingProgress(userId: string, db: Db = getPool()): Promise<OnboardingProgress> {
  const result = await db.query<OnboardingProgress>(
    `SELECT u.username IS NOT NULL AS username,
            EXISTS (SELECT 1 FROM tester_strategies AS s WHERE s.user_id = u.id) AS strategy,
            EXISTS (SELECT 1 FROM tester_runs AS r WHERE r.user_id = u.id AND r.status = 'completed') AS tested,
            EXISTS (SELECT 1 FROM strategy_deployments AS d WHERE d.user_id = u.id AND d.status <> 'stopped') AS running,
            EXISTS (SELECT 1 FROM broker_connections AS b WHERE b.user_id = u.id AND b.environment = 'practice' AND b.status = 'active') AS "practiceBroker",
            u.totp_enabled_at IS NOT NULL AS "twoStep"
       FROM auth_users AS u WHERE u.id = $1`,
    [userId],
  );
  return result.rows[0] ?? { username: false, strategy: false, tested: false, running: false, practiceBroker: false, twoStep: false };
}

/**
 * Activation funnel for people who signed up in the last `days` days (staff
 * excluded): how many reached each step, in order.
 */
export async function activationFunnel(days = 30, db: Db = getPool()) {
  const result = await db.query<{ signed_up: number; confirmed: number; username: number; strategy: number; tested: number; running: number; broker: number; paying: number }>(
    `WITH cohort AS (
       SELECT id, email_verified_at, username, plan FROM auth_users
        WHERE created_at > now() - ($1::int * interval '1 day') AND role = 'user'
     )
     SELECT COUNT(*)::int AS signed_up,
            COUNT(*) FILTER (WHERE email_verified_at IS NOT NULL)::int AS confirmed,
            COUNT(*) FILTER (WHERE username IS NOT NULL)::int AS username,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM tester_strategies AS s WHERE s.user_id = c.id))::int AS strategy,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM tester_runs AS r WHERE r.user_id = c.id AND r.status = 'completed'))::int AS tested,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM strategy_deployments AS d WHERE d.user_id = c.id))::int AS running,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM broker_connections AS b WHERE b.user_id = c.id))::int AS broker,
            COUNT(*) FILTER (WHERE ${paidSubscriptionSql("c.id")})::int AS paying
       FROM cohort AS c`,
    [days],
  );
  const row = result.rows[0];
  return {
    days,
    steps: [
      { step: "Signed up", count: row.signed_up },
      { step: "Confirmed email", count: row.confirmed },
      { step: "Saved a strategy", count: row.strategy },
      { step: "Ran a test", count: row.tested },
      { step: "Ran a strategy live", count: row.running },
      { step: "Connected a broker", count: row.broker },
      { step: "Paying for Pro", count: row.paying },
    ],
    username: row.username,
  };
}
