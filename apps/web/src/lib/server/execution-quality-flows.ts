import type { AuthUser } from "@trademind/api/lib/auth";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { getPool } from "@trademind/api/lib/market-data-store";
import { executionQuality, type Fill, type Outcome } from "@trademind/shared/execution/quality";
import { measuredCosts, MIN_FILLS_FOR_OWN_COSTS } from "@trademind/shared/execution/costs";
import type { FlowResult } from "./account-flows";

/** Most recent fills the report reads (plenty for stable averages, quick to compute). */
const MAX_FILLS = 2000;

export type QualityDeps = {
  fills: (userId: string) => Promise<Fill[]>;
  outcomes: (userId: string) => Promise<Outcome[]>;
};

const realDeps: QualityDeps = {
  async fills(userId) {
    const result = await getPool().query<{
      connection_id: string | null; label: string | null; symbol: string; direction: "BUY" | "SELL";
      planned_entry: string; fill_price: string; stop_loss: string; fill_seconds: string | null; filled_at: Date;
    }>(
      // Send-to-fill time from the execution log: when the order was sent ("submitting") to when the broker filled it.
      `SELECT i.connection_id, c.label, i.symbol, i.direction, i.planned_entry::text, i.fill_price::text, i.stop_loss::text, i.filled_at,
              (SELECT EXTRACT(EPOCH FROM (MAX(a.created_at) FILTER (WHERE a.action = 'filled') - MAX(a.created_at) FILTER (WHERE a.action = 'submitting')))::text
                 FROM execution_audit_log AS a WHERE a.intent_id = i.id) AS fill_seconds
         FROM order_intents AS i
         LEFT JOIN broker_connections AS c ON c.id = i.connection_id
        WHERE i.user_id = $1 AND i.fill_price IS NOT NULL AND i.filled_at IS NOT NULL
        ORDER BY i.filled_at DESC
        LIMIT ${MAX_FILLS}`,
      [userId],
    );
    return result.rows.map((row) => ({
      connectionId: row.connection_id,
      account: row.label ?? "A removed account",
      symbol: row.symbol,
      direction: row.direction,
      plannedEntry: Number(row.planned_entry),
      fillPrice: Number(row.fill_price),
      stopLoss: Number(row.stop_loss),
      fillSeconds: row.fill_seconds === null ? null : Number(row.fill_seconds),
      filledAt: row.filled_at.toISOString(),
    }));
  },
  async outcomes(userId) {
    const result = await getPool().query<{ connection_id: string | null; label: string | null; state: string; count: string }>(
      `SELECT i.connection_id, c.label, i.state, COUNT(*)::text AS count
         FROM order_intents AS i
         LEFT JOIN broker_connections AS c ON c.id = i.connection_id
        WHERE i.user_id = $1
        GROUP BY i.connection_id, c.label, i.state`,
      [userId],
    );
    return result.rows.map((row) => ({ connectionId: row.connection_id, account: row.label ?? "A removed account", state: row.state, count: Number(row.count) }));
  },
};

/** Slippage and refused orders per broker account, market and hour. Pro only. */
export async function executionQualityFlow(user: AuthUser, deps: QualityDeps = realDeps): Promise<FlowResult> {
  if (!getEntitlements(user).limits.executionReport) {
    return { status: 403, body: { error: "The execution quality report is part of the Pro plan.", code: "PRO_FEATURE" } };
  }
  const [fills, outcomes] = await Promise.all([deps.fills(user.id), deps.outcomes(user.id)]);
  return { status: 200, body: { report: executionQuality({ fills, outcomes }) } };
}

/**
 * The costs the user's own fills show, per market, for the tester to use in
 * place of its typical ones. Pro only, like the report it comes from.
 */
export async function ownCostsFlow(user: AuthUser, deps: QualityDeps = realDeps): Promise<FlowResult> {
  if (!getEntitlements(user).limits.executionReport) {
    // The tester asks on every load: answer "none" rather than an error that shows in the console of every Free user.
    return { status: 200, body: { locked: true, minFills: MIN_FILLS_FOR_OWN_COSTS, markets: [] } };
  }
  const fills = await deps.fills(user.id);
  return { status: 200, body: { minFills: MIN_FILLS_FOR_OWN_COSTS, markets: measuredCosts(fills) } };
}
