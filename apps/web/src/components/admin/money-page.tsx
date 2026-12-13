"use client";

import { useEffect, useState } from "react";
import type { CurrencyMoney } from "@trademind/api/lib/admin/money";
import { Button } from "../ui/button";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { AdminTable, TableFilters, useAdminList, useQueryState, type Column } from "./admin-table";
import { dateTime, pct, Pill, Section, Stat } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Money =
  | { available: false }
  | {
      available: true;
      currencies: CurrencyMoney[];
      trials: Array<{ month: string; ended: number; converted: number }>;
      cohorts: Array<{ cohort: string; size: number; offsets: number[] }>;
      ledger: { payments: number; unmatched: number };
      history: Array<{ day: string; data: { money?: Array<{ currency: string; mrr: number }> } }>;
    };

type Payment = { id: string; provider: string; reference: string; userId: string | null; email: string | null; username: string | null; amount: number; currency: string; status: string; occurredAt: string; subscription: string | null };
type Payments = { payments: Payment[]; total: number; page: number; pageSize: number };

/** Amounts are stored in the smallest unit (cents, kobo); both currencies use 100 per unit. */
export function money(amount: number | null | undefined, currency: string) {
  if (amount === null || amount === undefined) return "—";
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

function MrrHistory({ history, currency }: { history: Extract<Money, { available: true }>["history"]; currency: string }) {
  const points = history.map((row) => ({ day: row.day, mrr: row.data.money?.find((item) => item.currency === currency)?.mrr ?? 0 }));
  if (points.length < 2) return <p className="text-[11px] text-zinc-500">The MRR chart fills in day by day (one snapshot a day).</p>;
  const max = Math.max(1, ...points.map((point) => point.mrr));
  return (
    <div className="flex h-20 items-end gap-[2px]" role="img" aria-label={`MRR history in ${currency}`}>
      {points.map((point) => (
        <div key={point.day} title={`${point.day}: ${money(point.mrr, currency)}`} className="flex-1 rounded-t-sm bg-brand-300/70" style={{ height: `${Math.max(2, (point.mrr / max) * 80)}px` }} />
      ))}
    </div>
  );
}

const PAYMENT_COLUMNS: Column<Payment>[] = [
  { key: "when", label: "When", render: (row) => dateTime(row.occurredAt), csv: (row) => row.occurredAt },
  { key: "who", label: "Who", render: (row) => (row.username ? `@${row.username}` : row.email ?? <span className="text-amber-300">not matched to an account</span>), csv: (row) => row.email ?? "" },
  { key: "status", label: "Status", render: (row) => <Pill tone={row.status === "paid" ? "green" : row.status === "failed" ? "red" : "amber"}>{row.status}</Pill>, csv: (row) => row.status },
  { key: "amount", label: "Amount", align: "right", render: (row) => money(row.amount, row.currency), csv: (row) => (row.amount / 100).toFixed(2) },
  { key: "currency", label: "Currency", render: (row) => row.currency, csv: (row) => row.currency },
  { key: "provider", label: "Provider", render: (row) => row.provider, csv: (row) => row.provider },
  { key: "reference", label: "Reference", render: (row) => <span className="font-mono text-[11px] text-zinc-400">{row.reference}</span>, csv: (row) => row.reference },
];

/** "1 renewal", "2 renewals". */
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The months from the first one with any activity (all twelve are fetched; leading empty ones only add noise). */
function activeMonths<T extends { paid: number; refunded: number; failed: number; newSubs: number; churned: number; activeAtStart: number }>(months: T[]): T[] {
  const first = months.findIndex((month) => month.paid || month.refunded || month.failed || month.newSubs || month.churned || month.activeAtStart);
  return first === -1 ? months.slice(-1) : months.slice(first);
}

export function MoneyPage({ canExport }: { canExport: boolean }) {
  const call = useAdminApi();
  const { params } = useQueryState();
  const [data, setData] = useState<Money | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [exporting, setExporting] = useState(false);
  const payments = useAdminList<Payments>("/api/admin/money/payments");
  useEffect(() => {
    call<Money>("/api/admin/money").then(setData, (cause) => setError(cause instanceof Error ? cause.message : "The money figures could not be loaded."));
  }, [call]);

  async function exportCsv() {
    setExporting(true);
    try {
      const filters = new URLSearchParams([...params.entries()].filter(([key]) => ["currency", "status", "provider"].includes(key)));
      const result = await call<{ csv: string }>(`/api/admin/money/export${filters.size ? `?${filters}` : ""}`, { method: "POST" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([result.csv], { type: "text/csv" }));
      link.download = `corratrade-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The export could not be made.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <AdminHeading
        title="Money"
        description="Every figure is per currency and never added across currencies. MRR counts subscriptions that give Pro now, without trials; free Pro and trials are not revenue. Revenue is cash: paid minus refunded."
        actions={canExport && <Button size="sm" variant="secondary" disabled={exporting} onClick={() => void exportCsv()}>{exporting ? "Exporting…" : "Export payments (CSV)"}</Button>}
      />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-zinc-900/50" />}
      {data && !data.available && (
        <Section title="Billing is not set up yet">
          <p className="text-[12px] leading-5 text-zinc-400">The billing tables are missing. Apply migrations 010 and 028 before switching paid plans on, so every payment is recorded from the first one.</p>
        </Section>
      )}
      {data?.available && (
        <>
          {data.currencies.length === 0 && (
            <Section title="No subscriptions yet">
              <p className="text-[12px] text-zinc-400">When people start paying, their subscriptions and every payment show here. {data.ledger.payments} payments recorded so far.</p>
            </Section>
          )}
          {data.ledger.unmatched > 0 && <p className="text-[12px] text-amber-300">{data.ledger.unmatched} payment{data.ledger.unmatched === 1 ? " is" : "s are"} not matched to an account (the email at the provider differs). They still count in revenue.</p>}
          {data.currencies.map((item) => (
            <Section key={item.currency} title={`${item.currency}`}>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="MRR" value={money(item.mrr, item.currency)} foot={`ARR ${money(item.arr, item.currency)}`} />
                <Stat label="Paying subscriptions" value={item.activeSubscriptions} foot={`${plural(item.payingUsers, "paying user")} · ${item.pastDue} late on payment`} />
                <Stat label="ARPU (per paying user)" value={money(item.arpu, item.currency)} foot={item.ltvEstimate !== null ? `Lifetime value, estimate: ${money(item.ltvEstimate, item.currency)}` : "Lifetime value shows after 3 months of history"} />
                <Stat label="Next 30 days" value={money(item.renewalsNext30.amount, item.currency)} foot={`${plural(item.renewalsNext30.count, "renewal")} · ${item.scheduledCancellations.count} set to cancel (${money(item.scheduledCancellations.mrr, item.currency)} MRR)`} />
              </div>
              {item.unpricedSubscriptions > 0 && <p className="mt-2 text-[11px] text-amber-300">{item.unpricedSubscriptions} subscription{item.unpricedSubscriptions === 1 ? " has" : "s have"} no recorded price yet (it arrives with its next provider event), so MRR is understated.</p>}
              <div className="mt-4"><MrrHistory history={data.history} currency={item.currency} /></div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-160 text-[12px]">
                  <thead className="text-[10px] text-zinc-500">
                    <tr>{["Month", "Paid", "Refunded", "Net revenue", "Failed (recovered)", "New", "Ended", "Churn"].map((label, index) => <th key={label} className={`py-1 font-medium ${index ? "text-right" : "text-left"}`}>{label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900 font-mono tabular-nums">
                    {activeMonths(item.months).map((month) => (
                      <tr key={month.month}>
                        <td className="py-1.5 font-sans text-zinc-300">{month.month}</td>
                        <td className="text-right">{money(month.paid, item.currency)}</td>
                        <td className="text-right">{money(month.refunded, item.currency)}</td>
                        <td className="text-right text-zinc-100">{money(month.net, item.currency)}</td>
                        <td className="text-right" title="Failed charges, and how many were paid within 14 days">{month.failed}{month.failed > 0 && <span className="text-zinc-500"> ({month.recovered ?? 0})</span>}</td>
                        <td className="text-right">{month.newSubs}</td>
                        <td className="text-right">{month.churned}</td>
                        <td className="text-right">{pct(month.churnRatePct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          ))}
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Trials that became paid">
              {data.trials.length === 0 ? <p className="text-[12px] text-zinc-500">No trials have ended yet.</p> : (
                <table className="w-full text-[12px]">
                  <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 text-left font-medium">Trial ended in</th><th className="py-1 text-right font-medium">Trials</th><th className="py-1 text-right font-medium">Paid within 30 days</th></tr></thead>
                  <tbody className="divide-y divide-zinc-900 font-mono tabular-nums">
                    {data.trials.map((row) => <tr key={row.month}><td className="py-1.5 font-sans">{row.month}</td><td className="text-right">{row.ended}</td><td className="text-right">{row.converted} ({pct(row.ended ? (row.converted / row.ended) * 100 : null, 0)})</td></tr>)}
                  </tbody>
                </table>
              )}
            </Section>
            <Section title="Do payers stay? (by month of first payment)">
              {data.cohorts.length === 0 ? <p className="text-[12px] text-zinc-500">Appears after the first payments.</p> : (
                <table className="w-full text-[12px]">
                  <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 text-left font-medium">Started</th><th className="py-1 text-right font-medium">Payers</th>{[1, 2, 3, 4, 5].map((k) => <th key={k} className="py-1 text-right font-medium">+{k} mo</th>)}</tr></thead>
                  <tbody className="divide-y divide-zinc-900 font-mono tabular-nums">
                    {data.cohorts.map((row) => (
                      <tr key={row.cohort}><td className="py-1.5 font-sans">{row.cohort}</td><td className="text-right">{row.size}</td>
                        {[1, 2, 3, 4, 5].map((k) => <td key={k} className="text-right">{row.offsets[k] !== undefined && row.size ? pct((row.offsets[k] / row.size) * 100, 0) : "—"}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>
          </div>
        </>
      )}
      <Section title="Payments ledger">
        <TableFilters filters={[
          { key: "currency", label: "Currency", options: [["NGN", "NGN"], ["USD", "USD"]] },
          { key: "status", label: "Status", options: [["paid", "Paid"], ["failed", "Failed"], ["refunded", "Refunded"]] },
          { key: "provider", label: "Provider", options: [["paystack", "Paystack"], ["stripe", "Stripe"]] },
        ]} />
        {payments.error && <p className="mb-2 text-[12px] text-rose-300" role="alert">{payments.error}</p>}
        <AdminTable columns={PAYMENT_COLUMNS} rows={payments.data?.payments ?? null} total={payments.data?.total ?? 0} page={payments.data?.page ?? 1} pageSize={payments.data?.pageSize ?? 50} defaultSort="" rowKey={(row) => row.id} empty="No payments recorded yet." />
      </Section>
    </div>
  );
}
