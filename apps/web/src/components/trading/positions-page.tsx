"use client";

import { formatMoney } from "@/lib/format/money";
import { Fragment, useCallback, useEffect, useState } from "react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { brokersApi, type OrderView } from "@/lib/client/brokers-api";
import { dateTime, price } from "@/lib/client/format";
import { Button } from "../ui/button";
import { StatusPill } from "../ui/status-pill";
import { PanelTitle } from "../pages/shared";
import { TradeChart, type ChartTrade } from "../charts/trade-chart";
import { TradeCard } from "../ui/trade-card";
import { useConfirm } from "../ui/confirm-dialog";
import { ForwardTestPositions } from "./forward-test-positions";
import { useErrorToast } from "@/lib/client/use-error-toast";

/** A filled order as a chart: entry at the fill, exit at the close if there was one. */
function chartOf(order: OrderView): ChartTrade | null {
  if (order.fillPrice === null || !order.filledAt) return null;
  return {
    symbol: order.symbol,
    direction: order.direction === "BUY" ? "long" : "short",
    entry: { time: order.filledAt, price: order.fillPrice },
    exit: order.closePrice !== null && order.closedAt ? { time: order.closedAt, price: order.closePrice } : null,
    stop: order.stopLoss,
    target: order.takeProfit,
    decimals: getInstrument(order.symbol)?.priceDecimals ?? 5,
  };
}

/** The "Chart" toggle and the row it opens, shared by both tables. */
function ChartToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="text-[11px] text-brand-300 hover:underline" aria-expanded={open} onClick={onToggle}>
      {open ? "Hide" : "Chart"}
    </button>
  );
}

function ChartRow({ trade, columns }: { trade: ChartTrade; columns: number }) {
  return (
    <tr>
      <td colSpan={columns} className="px-2 pb-3 pt-1">
        {/* Orders do not record their strategy's timeframe; hourly candles suit most trades and longer ones scale up. */}
        <TradeChart trade={trade} timeframe="1h" />
      </td>
    </tr>
  );
}

const decimals = (symbol: string) => getInstrument(symbol)?.priceDecimals ?? 5;
const th = "px-2 py-1.5 text-left text-[10px] font-medium text-zinc-500";
const thNum = `${th} text-right`;
const td = "px-2 py-2 text-[11px] text-zinc-300";
const tdNum = `${td} text-right font-mono tabular-nums`;

const signed = (value: number | null, currency: string) =>
  value === null ? "–" : formatMoney(value, currency);

const STATE_LABEL: Record<string, string> = {
  closed: "Closed", rejected: "Rejected", expired: "Expired", failed: "Failed", cancelled: "Cancelled", approved: "Placing", submitted: "Placing", open: "Open", pending_approval: "Awaiting approval",
};

/** Real positions opened by strategies, with live P&L and a close button, and recent order history. */
export function PositionsPage() {
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState<OrderView[] | null>(null);
  const [recent, setRecent] = useState<OrderView[] | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [busy, setBusy] = useState<string | null>(null);
  const [chartFor, setChartFor] = useState<string | null>(null);
  // The phone list shows ten orders at a time; the desktop table scrolls inside its own box.
  const [recentShown, setRecentShown] = useState(10);
  const toggleChart = (id: string) => setChartFor((current) => (current === id ? null : id));

  const load = useCallback(async () => {
    try {
      const [live, history] = await Promise.all([brokersApi.orders("open"), brokersApi.orders("recent")]);
      setOpen(live.orders);
      setRecent(history.orders.filter((order) => !["open", "approved", "submitted"].includes(order.state)).slice(0, 50));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Positions could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => clearInterval(poll);
  }, [load]);

  async function close(order: OrderView) {
    if (!(await confirm({ title: `Close ${order.symbol} at the market now?`, body: "The position closes at the broker's current price, which may differ from the price shown.", confirmLabel: "Close position", tone: "danger" }))) return;
    setBusy(order.id);
    try {
      await brokersApi.orderAction(order.id, "close");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The position could not be closed. Close it at your broker.");
    } finally {
      setBusy(null);
      void load();
    }
  }

  return (
    <div className="dashboard-stack">
      {confirmDialog}
      <ForwardTestPositions />
      <section className="panel">
        <PanelTitle title="Broker positions" subtitle="Placed by your strategies on your broker accounts. Stops and targets are held at the broker." />
        {!open && !error && <div className="mt-3 h-24 animate-pulse rounded bg-zinc-900/60" aria-label="Loading" />}
        {open && (
          <>
            {/* Phones: cards instead of a wide table. */}
            <ul className="mt-2 space-y-2 sm:hidden">
              {open.length === 0 && <li className="py-8 text-center text-[11px] text-zinc-500">No open positions.</li>}
              {open.map((order) => {
                const chart = chartOf(order);
                const pnl = order.unrealizedPnl ?? 0;
                return (
                  <TradeCard
                    key={order.id}
                    market={order.symbol}
                    side={order.direction === "BUY" ? "long" : "short"}
                    status={order.environment === "live" ? <StatusPill tone="warning" dot={false}>Live</StatusPill> : order.state === "open" ? "Open" : STATE_LABEL[order.state]}
                    fields={[
                      { label: "Units", value: order.units.toLocaleString("en-US") },
                      { label: "Fill", value: price(order.fillPrice, decimals(order.symbol)) },
                      { label: "Stop", value: price(order.stopLoss, decimals(order.symbol)) },
                      { label: "Target", value: price(order.takeProfit, decimals(order.symbol)) },
                      { label: "Strategy", value: order.strategyName ?? "–" },
                      { label: "Account", value: order.connectionLabel ?? "–" },
                    ]}
                    result={{ label: "Open P&L", value: signed(order.unrealizedPnl, order.accountCurrency), tone: pnl > 0 ? "up" : pnl < 0 ? "down" : undefined }}
                    actions={
                      <>
                        {chart && <ChartToggle open={chartFor === order.id} onToggle={() => toggleChart(order.id)} />}
                        {order.state === "open" && (
                          <Button size="sm" variant="ghost" className="h-8 text-rose-200" disabled={busy === order.id} onClick={() => void close(order)}>
                            {busy === order.id ? "Closing…" : "Close"}
                          </Button>
                        )}
                      </>
                    }
                  >
                    {chart && chartFor === order.id && <div className="mt-3"><TradeChart trade={chart} timeframe="1h" /></div>}
                  </TradeCard>
                );
              })}
            </ul>
            <div className="mt-2 hidden overflow-x-auto sm:block">
              <table className="w-full min-w-180">
                <thead><tr><th className={th}>Market</th><th className={th}>Side</th><th className={thNum}>Units</th><th className={thNum}>Fill</th><th className={thNum}>Stop</th><th className={thNum}>Target</th><th className={thNum}>Open P&L</th><th className={th}>Strategy · account</th><th className={th} /><th className={th}><span className="sr-only">Chart</span></th></tr></thead>
                <tbody className="divide-y divide-zinc-900">
                  {open.length === 0 && <tr><td colSpan={10} className="px-2 py-8 text-center text-[11px] text-zinc-500">No open positions.</td></tr>}
                  {open.map((order) => {
                    const chart = chartOf(order);
                    return (
                      <Fragment key={order.id}>
                        <tr>
                          <td className={`${td} font-mono`}>{order.symbol}</td>
                          <td className={td}>{order.direction === "BUY" ? "▲ Long" : "▼ Short"}</td>
                          <td className={tdNum}>{order.units.toLocaleString("en-US")}</td>
                          <td className={tdNum}>{price(order.fillPrice, decimals(order.symbol))}</td>
                          <td className={tdNum}>{price(order.stopLoss, decimals(order.symbol))}</td>
                          <td className={tdNum}>{price(order.takeProfit, decimals(order.symbol))}</td>
                          <td className={`${tdNum} ${(order.unrealizedPnl ?? 0) > 0 ? "text-emerald-300" : (order.unrealizedPnl ?? 0) < 0 ? "text-rose-300" : ""}`}>{signed(order.unrealizedPnl, order.accountCurrency)}</td>
                          <td className={td}>{order.strategyName} · {order.connectionLabel}{order.environment === "live" && <StatusPill tone="warning" dot={false} className="ml-1.5">Live</StatusPill>}</td>
                          <td className={`${td} text-right`}>
                            {order.state === "open" ? (
                              <Button size="sm" variant="ghost" className="text-rose-200" disabled={busy === order.id} onClick={() => void close(order)}>{busy === order.id ? "Closing…" : "Close"}</Button>
                            ) : (
                              <StatusPill tone="info">{STATE_LABEL[order.state]}</StatusPill>
                            )}
                          </td>
                          <td className={td}>{chart && <ChartToggle open={chartFor === order.id} onToggle={() => toggleChart(order.id)} />}</td>
                        </tr>
                        {chart && chartFor === order.id && <ChartRow trade={chart} columns={10} />}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <PanelTitle title="Order history" subtitle="Every order your strategies made or proposed, and what became of it" />
        {recent && (
          <>
            <ul className="mt-2 space-y-2 sm:hidden">
              {recent.length === 0 && <li className="py-8 text-center text-[11px] text-zinc-500">No orders yet.</li>}
              {recent.slice(0, recentShown).map((order) => {
                const chart = chartOf(order);
                const pnl = order.realizedPnl ?? 0;
                return (
                  <TradeCard
                    key={order.id}
                    market={order.symbol}
                    side={order.direction === "BUY" ? "long" : "short"}
                    status={dateTime(order.createdAt)}
                    fields={[
                      { label: "Fill", value: price(order.fillPrice, decimals(order.symbol)) },
                      { label: "Exit", value: price(order.closePrice, decimals(order.symbol)) },
                      { label: "Outcome", value: `${STATE_LABEL[order.state] ?? order.state}${order.exitReason ? ` · ${order.exitReason}` : ""}` },
                    ]}
                    result={{ label: "Result", value: signed(order.realizedPnl, order.accountCurrency), tone: pnl > 0 ? "up" : pnl < 0 ? "down" : undefined }}
                    actions={chart && <ChartToggle open={chartFor === order.id} onToggle={() => toggleChart(order.id)} />}
                  >
                    {order.error && <p className="mt-2 text-[11px] text-rose-300">{order.error}</p>}
                    {chart && chartFor === order.id && <div className="mt-3"><TradeChart trade={chart} timeframe="1h" /></div>}
                  </TradeCard>
                );
              })}
            </ul>
            {recent.length > recentShown && (
              <div className="mt-2 text-center sm:hidden">
                <Button size="sm" variant="secondary" onClick={() => setRecentShown((count) => count + 10)}>Show more ({recent.length - recentShown} left)</Button>
              </div>
            )}
            <div className="mt-2 hidden max-h-120 overflow-auto sm:block">
              <table className="w-full min-w-180">
                <thead className="sticky top-0 bg-[var(--surface)]"><tr><th className={th}>Created</th><th className={th}>Market</th><th className={th}>Side</th><th className={thNum}>Fill</th><th className={thNum}>Exit</th><th className={thNum}>Result</th><th className={th}>Outcome</th><th className={th}><span className="sr-only">Chart</span></th></tr></thead>
                <tbody className="divide-y divide-zinc-900">
                  {recent.length === 0 && <tr><td colSpan={8} className="px-2 py-8 text-center text-[11px] text-zinc-500">No orders yet.</td></tr>}
                  {recent.map((order) => {
                    const chart = chartOf(order);
                    return (
                      <Fragment key={order.id}>
                        <tr>
                          <td className={td}>{dateTime(order.createdAt)}</td>
                          <td className={`${td} font-mono`}>{order.symbol}</td>
                          <td className={td}>{order.direction === "BUY" ? "▲ Long" : "▼ Short"}</td>
                          <td className={tdNum}>{price(order.fillPrice, decimals(order.symbol))}</td>
                          <td className={tdNum}>{price(order.closePrice, decimals(order.symbol))}</td>
                          <td className={`${tdNum} ${(order.realizedPnl ?? 0) > 0 ? "text-emerald-300" : (order.realizedPnl ?? 0) < 0 ? "text-rose-300" : ""}`}>{signed(order.realizedPnl, order.accountCurrency)}</td>
                          <td className={td} title={order.error ?? undefined}>{STATE_LABEL[order.state] ?? order.state}{order.exitReason ? ` · ${order.exitReason}` : ""}{order.error ? ` · ${order.error}` : ""}</td>
                          <td className={td}>{chart && <ChartToggle open={chartFor === order.id} onToggle={() => toggleChart(order.id)} />}</td>
                        </tr>
                        {chart && chartFor === order.id && <ChartRow trade={chart} columns={8} />}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
