// Admin console: the money, analysed per currency (never mixed), from the
// payments ledger and the subscriptions table.
//
// Definitions (all per currency, amounts in the smallest unit):
//   MRR          the monthly-normalised price of subscriptions that give Pro
//                now, trials excluded. ARR = 12 x MRR.
//   Revenue      paid minus refunded, by the month it happened.
//   New          subscriptions whose first payment fell in the month.
//   Churned      subscriptions that ended (cancelled or expired) in the month.
//   Churn rate   churned / subscriptions active at the start of the month.
//   ARPU         MRR / paying users.
//   LTV (est.)   ARPU / average monthly churn rate over the last 3 months;
//                shown only once there are 3 months of history.

import type { PoolClient } from "pg";
import { ENTITLED_SQL } from "../billing/entitlement";
import { getPool } from "../market-data-store";
import { PAGE_SIZE } from "./users";

type Db = Pick<PoolClient, "query">;

const MONTHLY_SQL = `CASE s.billing_interval
  WHEN 'week' THEN s.price_amount * 52.0 / 12
  WHEN 'month' THEN s.price_amount
  WHEN 'quarter' THEN s.price_amount / 3.0
  WHEN 'half_year' THEN s.price_amount / 6.0
  WHEN 'year' THEN s.price_amount / 12.0 END`;

async function tablesReady(db: Db) {
  const result = await db.query<{ subs: string | null; payments: string | null }>(
    "SELECT to_regclass('public.billing_subscriptions')::text AS subs, to_regclass('public.billing_payments')::text AS payments",
  );
  return Boolean(result.rows[0]?.subs && result.rows[0]?.payments);
}

export type CurrencyMoney = {
  currency: string;
  mrr: number;
  arr: number;
  activeSubscriptions: number;
  payingUsers: number;
  arpu: number | null;
  pastDue: number;
  scheduledCancellations: { count: number; mrr: number };
  renewalsNext30: { count: number; amount: number };
  unpricedSubscriptions: number;
  ltvEstimate: number | null;
  months: Array<{ month: string; paid: number; refunded: number; net: number; failed: number; recovered: number; newSubs: number; churned: number; activeAtStart: number; churnRatePct: number | null }>;
};

export async function getMoney(db: Db = getPool()) {
  if (!(await tablesReady(db))) return { available: false as const };
  const [current, months, trials, cohorts, totals, history] = await Promise.all([
    db.query<{ currency: string; mrr: string; active: number; paying: number; past_due: number; cancel_count: number; cancel_mrr: string; renew_count: number; renew_amount: string; unpriced: number }>(
      `SELECT COALESCE(s.currency, '???') AS currency,
              COALESCE(SUM(${MONTHLY_SQL}) FILTER (WHERE s.status <> 'trialing'), 0)::text AS mrr,
              COUNT(*) FILTER (WHERE s.status <> 'trialing')::int AS active,
              COUNT(DISTINCT s.user_id) FILTER (WHERE s.status <> 'trialing')::int AS paying,
              COUNT(*) FILTER (WHERE s.status = 'past_due')::int AS past_due,
              COUNT(*) FILTER (WHERE s.cancel_at_period_end)::int AS cancel_count,
              COALESCE(SUM(${MONTHLY_SQL}) FILTER (WHERE s.cancel_at_period_end), 0)::text AS cancel_mrr,
              COUNT(*) FILTER (WHERE NOT s.cancel_at_period_end AND s.current_period_end BETWEEN now() AND now() + interval '30 days')::int AS renew_count,
              COALESCE(SUM(s.price_amount) FILTER (WHERE NOT s.cancel_at_period_end AND s.current_period_end BETWEEN now() AND now() + interval '30 days'), 0)::text AS renew_amount,
              COUNT(*) FILTER (WHERE s.price_amount IS NULL)::int AS unpriced
         FROM billing_subscriptions AS s
        WHERE ${ENTITLED_SQL}
        GROUP BY 1`,
    ),
    db.query<{ currency: string; month: string; paid: string; refunded: string; failed: number; recovered: number; new_subs: number; churned: number; active_start: number }>(
      `WITH months AS (
         SELECT generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') AS start
       ), currencies AS (
         SELECT DISTINCT currency FROM billing_payments UNION SELECT DISTINCT currency FROM billing_subscriptions WHERE currency IS NOT NULL
       ),
       -- Each figure is totalled once per (currency, month) and joined in, rather
       -- than a sub-query per cell: that shape made Postgres estimate a cost in the
       -- millions and spend ~25 s compiling it (JIT) on a near-empty database.
       payments AS (
         SELECT p.currency, date_trunc('month', p.occurred_at) AS start,
                SUM(p.amount) FILTER (WHERE p.status = 'paid') AS paid,
                SUM(p.amount) FILTER (WHERE p.status = 'refunded') AS refunded,
                COUNT(*) FILTER (WHERE p.status = 'failed') AS failed,
                -- Failed charges later paid for the same subscription within 14 days.
                COUNT(*) FILTER (WHERE p.status = 'failed' AND p.provider_subscription_id IS NOT NULL AND EXISTS (
                  SELECT 1 FROM billing_payments AS q WHERE q.provider = p.provider AND q.provider_subscription_id = p.provider_subscription_id
                     AND q.status = 'paid' AND q.occurred_at > p.occurred_at AND q.occurred_at <= p.occurred_at + interval '14 days')) AS recovered
           FROM billing_payments AS p
          WHERE p.occurred_at >= date_trunc('month', now()) - interval '11 months'
          GROUP BY 1, 2
       ), firsts AS (
         SELECT currency, date_trunc('month', MIN(occurred_at)) AS start
           FROM billing_payments WHERE status = 'paid' AND provider_subscription_id IS NOT NULL GROUP BY provider, provider_subscription_id, currency
       ), new_subs AS (
         SELECT currency, start, COUNT(*) AS n FROM firsts GROUP BY 1, 2
       ), churned AS (
         SELECT currency, date_trunc('month', current_period_end) AS start, COUNT(*) AS n
           FROM billing_subscriptions WHERE status IN ('canceled', 'expired') AND currency IS NOT NULL GROUP BY 1, 2
       ), active_start AS (
         SELECT s.currency, m.start, COUNT(*) AS n
           FROM months AS m JOIN billing_subscriptions AS s
             ON s.currency IS NOT NULL AND s.status <> 'trialing' AND s.created_at < m.start
            AND (s.status NOT IN ('canceled', 'expired') OR s.current_period_end >= m.start)
          GROUP BY 1, 2
       )
       SELECT c.currency, to_char(m.start, 'YYYY-MM') AS month,
              COALESCE(p.paid, 0)::text AS paid,
              COALESCE(p.refunded, 0)::text AS refunded,
              COALESCE(p.failed, 0)::int AS failed,
              COALESCE(p.recovered, 0)::int AS recovered,
              COALESCE(n.n, 0)::int AS new_subs,
              COALESCE(ch.n, 0)::int AS churned,
              COALESCE(a.n, 0)::int AS active_start
         FROM currencies AS c CROSS JOIN months AS m
         LEFT JOIN payments AS p ON p.currency = c.currency AND p.start = m.start
         LEFT JOIN new_subs AS n ON n.currency = c.currency AND n.start = m.start
         LEFT JOIN churned AS ch ON ch.currency = c.currency AND ch.start = m.start
         LEFT JOIN active_start AS a ON a.currency = c.currency AND a.start = m.start
        ORDER BY c.currency, m.start`,
    ),
    // Trials that ended in each month, and how many paid within 30 days of the end.
    db.query<{ month: string; ended: number; converted: number }>(
      `SELECT to_char(date_trunc('month', u.trial_ends_at), 'YYYY-MM') AS month,
              COUNT(*)::int AS ended,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM billing_payments p WHERE p.user_id = u.id AND p.status = 'paid'
                   AND p.occurred_at <= u.trial_ends_at + interval '30 days'))::int AS converted
         FROM auth_users AS u
        WHERE u.trial_ends_at IS NOT NULL AND u.trial_ends_at < now() AND u.trial_ends_at >= date_trunc('month', now()) - interval '11 months'
        GROUP BY 1 ORDER BY 1`,
    ),
    // Payers grouped by the month of their first payment; how many still paid N months later.
    db.query<{ cohort: string; size: number; offsets: number[] }>(
      `WITH payer_months AS (
         SELECT DISTINCT user_id, date_trunc('month', occurred_at) AS month FROM billing_payments WHERE status = 'paid' AND user_id IS NOT NULL
       ), firsts AS (
         SELECT user_id, MIN(month) AS cohort FROM payer_months GROUP BY user_id
       )
       SELECT to_char(f.cohort, 'YYYY-MM') AS cohort, COUNT(DISTINCT f.user_id)::int AS size,
              ARRAY(SELECT COUNT(DISTINCT pm.user_id)::int FROM generate_series(0, 5) AS k
                     LEFT JOIN payer_months AS pm ON pm.month = f.cohort + make_interval(months => k)
                       AND pm.user_id IN (SELECT user_id FROM firsts WHERE cohort = f.cohort)
                     GROUP BY k ORDER BY k) AS offsets
         FROM firsts AS f
        WHERE f.cohort >= date_trunc('month', now()) - interval '11 months'
        GROUP BY f.cohort ORDER BY f.cohort`,
    ),
    db.query<{ payments: number; unmatched: number }>(
      "SELECT COUNT(*)::int AS payments, COUNT(*) FILTER (WHERE user_id IS NULL)::int AS unmatched FROM billing_payments",
    ),
    db.query<{ day: string; data: Record<string, unknown> }>(
      "SELECT to_char(day, 'YYYY-MM-DD') AS day, data FROM metrics_daily WHERE day > now() - interval '180 days' ORDER BY day",
    ).catch(() => ({ rows: [] })),
  ]);

  const byCurrency = new Map<string, CurrencyMoney>();
  const entry = (currency: string) => {
    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, {
        currency, mrr: 0, arr: 0, activeSubscriptions: 0, payingUsers: 0, arpu: null, pastDue: 0,
        scheduledCancellations: { count: 0, mrr: 0 }, renewalsNext30: { count: 0, amount: 0 }, unpricedSubscriptions: 0, ltvEstimate: null, months: [],
      });
    }
    return byCurrency.get(currency)!;
  };
  for (const row of current.rows) {
    const money = entry(row.currency);
    money.mrr = Math.round(Number(row.mrr));
    money.arr = money.mrr * 12;
    money.activeSubscriptions = row.active;
    money.payingUsers = row.paying;
    money.arpu = row.paying ? Math.round(money.mrr / row.paying) : null;
    money.pastDue = row.past_due;
    money.scheduledCancellations = { count: row.cancel_count, mrr: Math.round(Number(row.cancel_mrr)) };
    money.renewalsNext30 = { count: row.renew_count, amount: Number(row.renew_amount) };
    money.unpricedSubscriptions = row.unpriced;
  }
  for (const row of months.rows) {
    const paid = Number(row.paid);
    const refunded = Number(row.refunded);
    entry(row.currency).months.push({
      month: row.month, paid, refunded, net: paid - refunded, failed: row.failed, recovered: row.recovered, newSubs: row.new_subs,
      churned: row.churned, activeAtStart: row.active_start,
      churnRatePct: row.active_start ? (row.churned / row.active_start) * 100 : null,
    });
  }
  for (const money of byCurrency.values()) {
    // Last three complete months with subscribers at their start.
    const recent = money.months.slice(0, -1).filter((month) => month.activeAtStart > 0).slice(-3);
    if (recent.length === 3 && money.arpu !== null) {
      const churn = recent.reduce((sum, month) => sum + month.churned / month.activeAtStart, 0) / 3;
      money.ltvEstimate = churn > 0 ? Math.round(money.arpu / churn) : null;
    }
  }
  return {
    available: true as const,
    currencies: [...byCurrency.values()].sort((a, b) => b.mrr - a.mrr),
    trials: trials.rows,
    cohorts: cohorts.rows,
    ledger: totals.rows[0],
    history: history.rows,
  };
}

/** The payments ledger, newest first, paged; or every row for export. */
export async function listPayments(query: { currency?: string | null; status?: string | null; provider?: string | null; page?: number; all?: boolean }, db: Db = getPool()) {
  if (!(await tablesReady(db))) return { payments: [], total: 0, page: 1, pageSize: PAGE_SIZE };
  const currency = /^[A-Z]{3}$/.test(query.currency ?? "") ? query.currency : null;
  const status = ["paid", "failed", "refunded"].includes(query.status ?? "") ? query.status : null;
  const provider = ["stripe", "paystack"].includes(query.provider ?? "") ? query.provider : null;
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const result = await db.query<{ id: string; provider: string; provider_payment_id: string; email: string | null; username: string | null; user_id: string | null; amount: string; currency: string; status: string; occurred_at: Date; provider_subscription_id: string | null; total: string }>(
    `SELECT p.id, p.provider, p.provider_payment_id, u.email, u.username, p.user_id, p.amount::text, p.currency, p.status, p.occurred_at, p.provider_subscription_id,
            COUNT(*) OVER () AS total
       FROM billing_payments AS p LEFT JOIN auth_users AS u ON u.id = p.user_id
      WHERE ($1::text IS NULL OR p.currency = $1) AND ($2::text IS NULL OR p.status = $2) AND ($3::text IS NULL OR p.provider = $3)
      ORDER BY p.occurred_at DESC, p.id
      ${query.all ? "LIMIT 100000" : `LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`}`,
    [currency, status, provider],
  );
  return {
    payments: result.rows.map((row) => ({
      id: row.id, provider: row.provider, reference: row.provider_payment_id, userId: row.user_id, email: row.email, username: row.username,
      amount: Number(row.amount), currency: row.currency, status: row.status, occurredAt: row.occurred_at.toISOString(), subscription: row.provider_subscription_id,
    })),
    total: Number(result.rows[0]?.total ?? 0),
    page,
    pageSize: PAGE_SIZE,
  };
}
