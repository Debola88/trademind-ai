import type { PoolClient } from "pg";
import type { AccountCaps } from "@trademind/shared/execution/account-caps";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export async function getAccountCaps(userId: string, db: Db = getPool()): Promise<AccountCaps> {
  const result = await db.query<{ d: string | null; o: string | null; cl: number | null; ch: number | null }>(
    "SELECT max_daily_loss_percent::text AS d, max_open_risk_percent::text AS o, cooldown_losses AS cl, cooldown_hours AS ch FROM account_risk_caps WHERE user_id = $1",
    [userId],
  );
  const row = result.rows[0];
  return {
    maxDailyLossPercent: row?.d == null ? null : Number(row.d),
    maxOpenRiskPercent: row?.o == null ? null : Number(row.o),
    cooldownLosses: row?.cl ?? null,
    cooldownHours: row?.ch ?? null,
  };
}

export async function saveAccountCaps(userId: string, caps: AccountCaps, db: Db = getPool()) {
  await db.query(
    `INSERT INTO account_risk_caps (user_id, max_daily_loss_percent, max_open_risk_percent, cooldown_losses, cooldown_hours) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id) DO UPDATE SET max_daily_loss_percent = EXCLUDED.max_daily_loss_percent,
       max_open_risk_percent = EXCLUDED.max_open_risk_percent, cooldown_losses = EXCLUDED.cooldown_losses,
       cooldown_hours = EXCLUDED.cooldown_hours, updated_at = now()`,
    [userId, caps.maxDailyLossPercent, caps.maxOpenRiskPercent, caps.cooldownLosses ?? null, caps.cooldownHours ?? null],
  );
}

/**
 * What every strategy together has on one broker account, in the account's
 * currency: the risk of open and waiting orders (other than `exceptId`) and
 * today's realized losses (UTC day).
 */
export async function accountTotals(db: Db, connectionId: string, accountCurrency: string, now: Date, exceptId: string | null = null) {
  const [open, loss, recent] = await Promise.all([
    db.query<{ risk: string | null }>(
      `SELECT COALESCE(SUM(risk_amount), 0)::text AS risk FROM order_intents
        WHERE connection_id = $1 AND account_currency = $2
          AND state IN ('pending_approval', 'approved', 'submitted', 'open')
          AND (state <> 'pending_approval' OR expires_at IS NULL OR expires_at >= now())
          AND ($3::uuid IS NULL OR id <> $3::uuid)`,
      [connectionId, accountCurrency, exceptId],
    ),
    db.query<{ loss: string | null }>(
      `SELECT COALESCE(-SUM(LEAST(realized_pnl, 0)), 0)::text AS loss FROM order_intents
        WHERE connection_id = $1 AND account_currency = $2 AND state = 'closed'
          AND closed_at >= date_trunc('day', $3::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [connectionId, accountCurrency, now],
    ),
    // The latest closed trades on the account, newest first, for the losing streak.
    db.query<{ pnl: string; closed_at: Date }>(
      `SELECT realized_pnl::text AS pnl, closed_at FROM order_intents
        WHERE connection_id = $1 AND state = 'closed' AND realized_pnl IS NOT NULL AND closed_at IS NOT NULL
        ORDER BY closed_at DESC LIMIT 12`,
      [connectionId],
    ),
  ]);
  let lossStreak = 0;
  for (const row of recent.rows) {
    if (Number(row.pnl) < 0) lossStreak += 1;
    else break;
  }
  const last = recent.rows[0]?.closed_at ?? null;
  return {
    openRisk: Number(open.rows[0]?.risk ?? 0),
    lossToday: Number(loss.rows[0]?.loss ?? 0),
    lossStreak,
    hoursSinceLastTrade: last ? (now.getTime() - last.getTime()) / 3_600_000 : Infinity,
  };
}
