// The trade journal: the user's closed trades (paper and broker) with their
// reviews. Paper trades belong to a user through paper_trades.session_id
// (the user's id); broker orders through order_intents.user_id.

import type { PoolClient } from "pg";
import type { Review } from "@trademind/shared/journal/journal";
import { calculatePaperTradeRiskUsd } from "@trademind/shared/paper-trade-math";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;

export type JournalTrade = {
  kind: "paper" | "broker";
  id: string;
  symbol: string;
  side: "Long" | "Short";
  strategy: string | null;
  /** Placed by a strategy (true) or by hand (false), even if the strategy was deleted since. */
  fromStrategy: boolean;
  openedAt: string;
  closedAt: string;
  pnl: number;
  currency: string;
  /** Result in R, when the trade's risk is known. */
  r: number | null;
  /** The note kept on a paper trade (its own field, unchanged by reviews). */
  note: string;
  review: (Review & { updatedAt: string }) | null;
};

type Row = {
  kind: "paper" | "broker";
  id: string;
  symbol: string;
  side: "Long" | "Short";
  strategy: string | null;
  from_strategy: boolean;
  opened_at: Date;
  closed_at: Date;
  pnl: string;
  currency: string;
  r: string | null;
  note: string | null;
  size_lots: string | null;
  entry_price: string | null;
  stop_price: string | null;
  followed_plan: Review["followedPlan"];
  moods: string[] | null;
  tags: string[] | null;
  lesson: string | null;
  reviewed_at: Date | null;
};

/**
 * The trade's result in R. Strategy trades store their risk; manual paper
 * trades do not, so it is worked out from their entry, stop and size.
 */
function resultInR(row: Row): number | null {
  if (row.r !== null && Number.isFinite(Number(row.r))) return Number(row.r);
  if (row.kind !== "paper") return null;
  try {
    const risk = calculatePaperTradeRiskUsd({ symbol: row.symbol, sizeLots: Number(row.size_lots), entry: Number(row.entry_price), stop: Number(row.stop_price) });
    const pnl = Number(row.pnl);
    return risk > 0 && Number.isFinite(pnl) ? pnl / risk : null;
  } catch {
    // A market that needs an exchange rate, or incomplete levels: no R.
    return null;
  }
}

/** Closed trades, newest first, with their reviews. */
export async function listJournal(userId: string, { limit = 200 }: { limit?: number } = {}, db: Db = getPool()): Promise<JournalTrade[]> {
  const result = await db.query<Row>(
    `SELECT t.*, j.followed_plan, j.moods, j.tags, j.lesson, j.updated_at AS reviewed_at
       FROM (
         SELECT 'paper'::text AS kind, p.id, p.symbol, p.side, d.name AS strategy, p.opened_at, p.closed_at,
                p.pnl_usd::text AS pnl, 'USD'::text AS currency,
                (p.pnl_usd / NULLIF(p.risk_usd, 0))::text AS r, p.journal AS note,
                p.size_lots::text, p.entry_price::text, p.stop_price::text, (p.version_id IS NOT NULL) AS from_strategy
           FROM paper_trades AS p
           LEFT JOIN strategy_deployments AS d ON d.id = p.deployment_id
          WHERE p.session_id = $1 AND p.status = 'CLOSED' AND p.closed_at IS NOT NULL
         UNION ALL
         SELECT 'broker', o.id, o.symbol, CASE WHEN o.direction = 'BUY' THEN 'Long' ELSE 'Short' END, d.name,
                COALESCE(o.filled_at, o.created_at), o.closed_at,
                o.realized_pnl::text, o.account_currency,
                (o.realized_pnl / NULLIF(o.risk_amount, 0))::text, NULL,
                NULL, NULL, NULL, (o.version_id IS NOT NULL)
           FROM order_intents AS o
           LEFT JOIN strategy_deployments AS d ON d.id = o.deployment_id
          WHERE o.user_id = $1 AND o.state = 'closed' AND o.closed_at IS NOT NULL AND o.realized_pnl IS NOT NULL
       ) AS t
       LEFT JOIN trade_journal AS j ON j.user_id = $1 AND j.trade_kind = t.kind AND j.trade_id = t.id
      ORDER BY t.closed_at DESC
      LIMIT $2`,
    [userId, Math.min(Math.max(limit, 1), 500)],
  );
  return result.rows.map((row) => ({
    kind: row.kind,
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    strategy: row.strategy,
    fromStrategy: row.from_strategy,
    openedAt: row.opened_at.toISOString(),
    closedAt: row.closed_at.toISOString(),
    pnl: Number(row.pnl),
    currency: row.currency,
    r: resultInR(row),
    note: row.note ?? "",
    review: row.reviewed_at
      ? { followedPlan: row.followed_plan, moods: row.moods ?? [], tags: row.tags ?? [], lesson: row.lesson ?? "", updatedAt: row.reviewed_at.toISOString() }
      : null,
  }));
}

/**
 * All of the user's closed trades and how many are reviewed. The list above
 * is capped at the newest trades, so the totals are counted here.
 */
export async function journalCounts(userId: string, db: Db = getPool()) {
  const result = await db.query<{ closed: string; reviewed: string }>(
    `SELECT
       ((SELECT COUNT(*) FROM paper_trades WHERE session_id = $1 AND status = 'CLOSED' AND closed_at IS NOT NULL)
        + (SELECT COUNT(*) FROM order_intents WHERE user_id = $1 AND state = 'closed' AND closed_at IS NOT NULL AND realized_pnl IS NOT NULL))::text AS closed,
       (SELECT COUNT(*) FROM trade_journal AS j
         WHERE j.user_id = $1
           AND ((j.trade_kind = 'paper' AND EXISTS (SELECT 1 FROM paper_trades AS p WHERE p.id = j.trade_id AND p.session_id = $1 AND p.status = 'CLOSED' AND p.closed_at IS NOT NULL))
             OR (j.trade_kind = 'broker' AND EXISTS (SELECT 1 FROM order_intents AS o WHERE o.id = j.trade_id AND o.user_id = $1 AND o.state = 'closed' AND o.closed_at IS NOT NULL AND o.realized_pnl IS NOT NULL))))::text AS reviewed`,
    [userId],
  );
  return { closed: Number(result.rows[0]?.closed ?? 0), reviewed: Number(result.rows[0]?.reviewed ?? 0) };
}

/** Orders the user rejected, and every order they approved or rejected, in the last 90 days (expired ones are not decisions). */
export async function approvalCounts(userId: string, db: Db = getPool()) {
  const result = await db.query<{ skipped: string; decided: string }>(
    `SELECT COUNT(*) FILTER (WHERE action = 'rejected')::text AS skipped, COUNT(*)::text AS decided
       FROM execution_audit_log
      WHERE user_id = $1 AND action IN ('approved', 'rejected') AND created_at > now() - interval '90 days'`,
    [userId],
  );
  return { skipped: Number(result.rows[0]?.skipped ?? 0), decided: Number(result.rows[0]?.decided ?? 0) };
}

export class JournalError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Saves (or replaces) the review of one of the user's own closed trades. */
export async function saveReview(userId: string, kind: "paper" | "broker", tradeId: string, review: Review, db: Db = getPool()) {
  const owned = await db.query(
    kind === "paper"
      // The same conditions as the journal list, so only trades it can show are reviewed.
      ? "SELECT 1 FROM paper_trades WHERE id = $1 AND session_id = $2 AND status = 'CLOSED' AND closed_at IS NOT NULL"
      : "SELECT 1 FROM order_intents WHERE id = $1 AND user_id = $2 AND state = 'closed' AND closed_at IS NOT NULL AND realized_pnl IS NOT NULL",
    [tradeId, userId],
  );
  if ((owned.rowCount ?? 0) === 0) throw new JournalError("That closed trade was not found.", 404);
  await db.query(
    `INSERT INTO trade_journal (user_id, trade_kind, trade_id, followed_plan, moods, tags, lesson)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, trade_kind, trade_id) DO UPDATE SET
       followed_plan = EXCLUDED.followed_plan, moods = EXCLUDED.moods, tags = EXCLUDED.tags,
       lesson = EXCLUDED.lesson, updated_at = now()`,
    [userId, kind, tradeId, review.followedPlan, review.moods, review.tags, review.lesson],
  );
}

/** Removes a review (the trade itself is untouched). */
export async function deleteReview(userId: string, kind: "paper" | "broker", tradeId: string, db: Db = getPool()) {
  await db.query("DELETE FROM trade_journal WHERE user_id = $1 AND trade_kind = $2 AND trade_id = $3", [userId, kind, tradeId]);
}
