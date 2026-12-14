"use client";

import { useCallback, useEffect, useState } from "react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { brokersApi, type OrderView } from "@/lib/client/brokers-api";
import { shortDuration } from "@/lib/client/format-time";
import { price } from "@/lib/client/format";
import { Button } from "../ui/button";
import { StatusPill } from "../ui/status-pill";
import { PanelTitle } from "../pages/shared";
import { OverrideNotice } from "../journal/override-notice";
import { useOverrideWarnings } from "@/lib/client/use-override-warnings";
import { useErrorToast } from "@/lib/client/use-error-toast";

const decimals = (symbol: string) => getInstrument(symbol)?.priceDecimals ?? 5;

/** Orders waiting for the user's yes or no, with the time left on each. */
export function ApprovalsPage() {
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [busy, setBusy] = useState<string | null>(null);
  const warnings = useOverrideWarnings();
  const [confirmReject, setConfirmReject] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setOrders((await brokersApi.orders("pending")).orders);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Approvals could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    const clock = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [load]);

  async function decide(id: string, action: "approve" | "reject") {
    setBusy(id);
    setError("");
    try {
      await brokersApi.orderAction(id, action);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The decision could not be saved.");
    } finally {
      setBusy(null);
      void load();
    }
  }

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle title="Approvals" subtitle="Orders your strategies want to place. Nothing is sent until you approve." />
        {!orders && !error && <div className="mt-3 h-24 animate-pulse rounded bg-zinc-900/60" aria-label="Loading" />}
        {orders && orders.length === 0 && <p className="mt-4 text-[11px] text-zinc-400">Nothing is waiting. When a strategy set to “ask me each time” signals, the order appears here.</p>}
        <ul className="mt-3 space-y-2">
          {orders?.map((order) => {
            const left = order.expiresAt ? Date.parse(order.expiresAt) - now : null;
            return (
              <li key={order.id} className="rounded-lg border border-zinc-800 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 text-[13px] text-zinc-100">
                      <StatusPill tone={order.direction === "BUY" ? "positive" : "negative"} dot={false}>{order.direction === "BUY" ? "▲ Buy" : "▼ Sell"}</StatusPill>
                      <span className="font-mono">{order.symbol}</span>
                      {order.environment === "live" && <StatusPill tone="warning" dot={false}>Live account</StatusPill>}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-400">{order.strategyName} · {order.connectionLabel}</p>
                  </div>
                  <span className="text-[11px] text-zinc-400">{left === null ? "" : left > 0 ? `${shortDuration(left)} left` : "Expiring"}</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-[11px] sm:grid-cols-5">
                  {[
                    ["Entry around", price(order.plannedEntry, decimals(order.symbol))],
                    ["Stop loss", price(order.stopLoss, decimals(order.symbol))],
                    ["Take profit", price(order.takeProfit, decimals(order.symbol))],
                    ["Size", `${order.units.toLocaleString("en-US")} units`],
                    ["At risk", `${order.accountCurrency} ${order.riskAmount.toFixed(2)}`],
                  ].map(([label, value]) => (
                    <div key={label}><dt className="text-zinc-500">{label}</dt><dd className="font-mono text-zinc-100 tabular-nums">{value}</dd></div>
                  ))}
                </dl>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" disabled={busy !== null} onClick={() => void decide(order.id, "approve")}>{busy === order.id ? "Placing…" : "Approve and place"}</Button>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => (warnings.reject ? setConfirmReject(order.id) : void decide(order.id, "reject"))}>Reject</Button>
                </div>
                {confirmReject === order.id && warnings.reject && (
                  <OverrideNotice warning={warnings.reject} stopLabel="Keep the order" goLabel="Reject anyway" onStop={() => setConfirmReject(null)} onGo={() => { setConfirmReject(null); void decide(order.id, "reject"); }} />
                )}
                <p className="mt-2 text-[10px] text-zinc-500">The price and size are checked again when you approve; if the levels no longer hold, the order is not placed.</p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
