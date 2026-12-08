"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { strategiesApi, type ForwardTestTrade } from "@/lib/client/strategies-api";
import { dateTime, price, signedR } from "@/lib/client/format";
import { PanelTitle } from "../pages/shared";
import { StatusPill } from "../ui/status-pill";
import { TradeChart, type ChartTrade } from "../charts/trade-chart";
import { TradeCard } from "../ui/trade-card";

// The paper trades your own strategies opened while forward testing, next to
// the broker positions on the Positions page. Read-only: a forward test's
// trades close by the strategy's own rules, so the results stay honest.

const decimals = (symbol: string) => getInstrument(symbol)?.priceDecimals ?? 5;
const money = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}$${Math.abs(value).toFixed(2)}`;
const rOf = (trade: ForwardTestTrade) => (trade.riskUsd && trade.riskUsd > 0 ? trade.pnl / trade.riskUsd : null);

function chartOf(trade: ForwardTestTrade): ChartTrade {
  return {
    symbol: trade.symbol,
    direction: trade.side === "Long" ? "long" : "short",
    entry: { time: trade.openedAt, price: trade.entry },
    exit: trade.status === "CLOSED" && trade.closedAt ? { time: trade.closedAt, price: trade.current } : null,
    stop: trade.stop,
    target: trade.target,
    decimals: decimals(trade.symbol),
  };
}

const th = "px-2 py-1.5 text-left text-[10px] font-medium text-zinc-500";
const thNum = `${th} text-right`;
const td = "px-2 py-2 text-[11px] text-zinc-300";
const tdNum = `${td} text-right font-mono tabular-nums`;
const tone = (value: number) => (value > 0 ? "text-emerald-300" : value < 0 ? "text-rose-300" : "");

function TradeList({ trades, empty, chartFor, onChart }: { trades: ForwardTestTrade[]; empty: string; chartFor: string | null; onChart: (id: string) => void }) {
  const closed = trades.some((trade) => trade.status === "CLOSED");
  return (
    <>
      <ul className="mt-2 space-y-2 sm:hidden">
        {trades.length === 0 && <li className="py-6 text-center text-[11px] text-zinc-500">{empty}</li>}
        {trades.map((trade) => {
          const r = rOf(trade);
          return (
            <TradeCard
              key={trade.id}
              market={trade.symbol}
              side={trade.side === "Long" ? "long" : "short"}
              status={<StatusPill tone="info" dot={false}>Paper</StatusPill>}
              fields={[
                // Links to the strategy, as the desktop table does.
                { label: "Strategy", value: <Link href={`/strategies?open=${trade.deploymentId}`} className="hover:text-zinc-100 hover:underline">{trade.strategyName}</Link> },
                { label: "Entry", value: price(trade.entry, decimals(trade.symbol)) },
                { label: "Stop", value: price(trade.stop, decimals(trade.symbol)) },
                { label: "Target", value: trade.target === null ? "–" : price(trade.target, decimals(trade.symbol)) },
                { label: trade.status === "OPEN" ? "Opened" : "Closed", value: dateTime(trade.status === "OPEN" ? trade.openedAt : (trade.closedAt ?? trade.openedAt)) },
                ...(trade.exitReason ? [{ label: "Exit", value: trade.exitReason }] : []),
              ]}
              result={{ label: trade.status === "OPEN" ? "Open P&L" : "Result", value: `${money(trade.pnl)}${r === null ? "" : ` · ${signedR(r)}`}`, tone: trade.pnl > 0 ? "up" : trade.pnl < 0 ? "down" : undefined }}
              actions={
                <button type="button" className="text-[11px] text-brand-300 hover:underline" aria-expanded={chartFor === trade.id} onClick={() => onChart(trade.id)}>
                  {chartFor === trade.id ? "Hide" : "Chart"}
                </button>
              }
            >
              {chartFor === trade.id && <div className="mt-3"><TradeChart trade={chartOf(trade)} timeframe="1h" /></div>}
            </TradeCard>
          );
        })}
      </ul>
      <div className="mt-2 hidden overflow-x-auto sm:block">
        <table className="w-full min-w-180">
          <thead>
            <tr>
              <th className={th}>Market</th><th className={th}>Side</th><th className={th}>Strategy</th><th className={thNum}>Entry</th><th className={thNum}>Stop</th><th className={thNum}>Target</th>
              <th className={th}>{closed ? "Closed" : "Opened"}</th><th className={thNum}>{closed ? "Result" : "Open P&L"}</th><th className={th}><span className="sr-only">Chart</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900">
            {trades.length === 0 && <tr><td colSpan={9} className="px-2 py-6 text-center text-[11px] text-zinc-500">{empty}</td></tr>}
            {trades.map((trade) => {
              const r = rOf(trade);
              return (
                <Fragment key={trade.id}>
                  <tr>
                    <td className={`${td} font-mono`}>{trade.symbol}</td>
                    <td className={td}>{trade.side === "Long" ? "▲ Long" : "▼ Short"}</td>
                    <td className={td}><Link href={`/strategies?open=${trade.deploymentId}`} className="hover:text-zinc-100 hover:underline">{trade.strategyName}</Link></td>
                    <td className={tdNum}>{price(trade.entry, decimals(trade.symbol))}</td>
                    <td className={tdNum}>{price(trade.stop, decimals(trade.symbol))}</td>
                    <td className={tdNum}>{trade.target === null ? "–" : price(trade.target, decimals(trade.symbol))}</td>
                    <td className={td}>{dateTime(trade.status === "OPEN" ? trade.openedAt : (trade.closedAt ?? trade.openedAt))}{trade.exitReason ? ` · ${trade.exitReason}` : ""}</td>
                    <td className={`${tdNum} ${tone(trade.pnl)}`}>{money(trade.pnl)}{r === null ? "" : ` · ${signedR(r)}`}</td>
                    <td className={td}>
                      <button type="button" className="text-[11px] text-brand-300 hover:underline" aria-expanded={chartFor === trade.id} onClick={() => onChart(trade.id)}>
                        {chartFor === trade.id ? "Hide" : "Chart"}
                      </button>
                    </td>
                  </tr>
                  {chartFor === trade.id && (
                    <tr><td colSpan={9} className="px-2 pb-3 pt-1"><TradeChart trade={chartOf(trade)} timeframe="1h" /></td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ForwardTestPositions() {
  const [trades, setTrades] = useState<ForwardTestTrade[] | null>(null);
  const [error, setError] = useState("");
  const [chartFor, setChartFor] = useState<string | null>(null);
  const toggle = (id: string) => setChartFor((current) => (current === id ? null : id));

  const load = useCallback(async () => {
    try {
      setTrades((await strategiesApi.forwardTrades()).trades);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your forward-test trades could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => clearInterval(poll);
  }, [load]);

  const open = trades?.filter((trade) => trade.status === "OPEN") ?? [];
  const closed = trades?.filter((trade) => trade.status === "CLOSED") ?? [];

  return (
    <section className="panel">
      <PanelTitle
        title="Forward tests (paper)"
        subtitle="Trades your own strategies opened in paper money, by their rules, on live prices. They close by the same rules."
      />
      {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
      {!trades && !error && <div className="mt-3 h-20 animate-pulse rounded bg-zinc-900/60" aria-label="Loading" />}
      {trades && trades.length === 0 && (
        <p className="mt-3 rounded-lg border border-dashed border-zinc-800 px-4 py-6 text-center text-[12px] leading-5 text-zinc-400">
          No forward-test trades yet. In <Link href="/strategies" className="text-brand-300 hover:underline">My Strategies</Link>, run a saved strategy in
          “Forward test (paper)” mode and its trades appear here as soon as a setup fills.
        </p>
      )}
      {trades && trades.length > 0 && (
        <>
          <h3 className="mt-3 text-[11px] font-medium text-zinc-400">Open · {open.length}</h3>
          <TradeList trades={open} empty="No open forward-test trades." chartFor={chartFor} onChart={toggle} />
          {closed.length > 0 && (
            <>
              <h3 className="mt-5 text-[11px] font-medium text-zinc-400">Recently closed · {closed.length}</h3>
              <TradeList trades={closed} empty="" chartFor={chartFor} onChart={toggle} />
            </>
          )}
        </>
      )}
    </section>
  );
}
