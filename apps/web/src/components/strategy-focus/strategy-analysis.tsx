"use client";

import { Fragment, useState } from "react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import type { Deployment, DeploymentDetail } from "@/lib/client/strategies-api";
import { dateTime, price } from "@/lib/client/format";
import type { ChartTimeframe } from "@/lib/charts/trade-window";
import { CandlestickChartView, PanelTitle } from "@/components/pages/shared";
import { TradeChart } from "@/components/charts/trade-chart";
import { Button, cn } from "@/components/ui/button";
import { MarketCard } from "./strategy-checks";
import { useFocusedDeployment } from "./use-focused-deployment";

// Market Analysis for one of the user's running strategies: its markets only,
// charted on its own timeframe first, with its latest check and its history on
// the chosen market.

const CHART_TIMEFRAME: Record<string, string> = { M15: "15m", H1: "1H", H4: "4H", D1: "1D" };
const TRADE_TIMEFRAME: Record<string, ChartTimeframe> = { M15: "15min", H1: "1h", H4: "4h", D1: "1day" };
const money = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}$${Math.abs(value).toFixed(2)}`;

function Analysis({ detail }: { detail: DeploymentDetail }) {
  const { deployment, checks, signals, trades } = detail;
  const [market, setMarket] = useState(deployment.instruments[0] ?? "EUR/USD");
  const [timeframe, setTimeframe] = useState(CHART_TIMEFRAME[deployment.entryTimeframe] ?? "1H");
  const [chartFor, setChartFor] = useState<string | null>(null);
  const digits = getInstrument(market)?.priceDecimals ?? 5;
  const marketTrades = trades.filter((trade) => trade.symbol === market);
  const marketSignals = signals.filter((signal) => signal.symbol === market).slice(0, 10);

  return (
    <div className="dashboard-stack">
      <div className="analysis-toolbar panel">
        <div>
          <span className="field-label">MARKET</span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Market">
            {deployment.instruments.map((symbol) => (
              <button
                key={symbol}
                type="button"
                aria-pressed={market === symbol}
                onClick={() => {
                  setMarket(symbol);
                  setChartFor(null);
                }}
                className={cn(
                  "rounded-full border px-3 py-1.5 font-mono text-[12px]",
                  market === symbol ? "border-brand-300/50 bg-brand-300/10 text-brand-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200",
                )}
              >
                {symbol}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="field-label">TIMEFRAME</span>
          <div className="segmented">
            {["15m", "1H", "4H", "1D"].map((value) => (
              <Button key={value} variant="ghost" size="sm" className={timeframe === value ? "selected" : ""} aria-pressed={timeframe === value} onClick={() => setTimeframe(value)}>
                {value}
                {value === CHART_TIMEFRAME[deployment.entryTimeframe] && <span className="ml-1 text-[9px] text-brand-300">its</span>}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="panel analysis-chart">
          <PanelTitle title={`${market} · ${deployment.name}`} subtitle={`Stored ${timeframe} candles; it trades on ${deployment.entryTimeframe}`} />
          <CandlestickChartView pair={market} timeframe={timeframe} />
        </div>
        <MarketCard symbol={market} check={checks.find((check) => check.symbol === market)} deployment={deployment} now={Date.now()} />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <section className="panel">
          <PanelTitle title={`Its trades on ${market}`} subtitle="Open and closed, each with its chart" />
          {marketTrades.length === 0 ? (
            <p className="mt-3 text-[12px] text-zinc-500">
              {deployment.mode === "signals" ? "Signals only: it opens no trades." : `No trades on ${market} yet.`}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-zinc-900">
              {marketTrades.map((trade) => (
                <Fragment key={trade.id}>
                  <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-[12px]">
                    <span className="flex items-center gap-2">
                      <span className={trade.side === "Long" ? "text-emerald-300" : "text-rose-300"}>{trade.side === "Long" ? "▲" : "▼"}</span>
                      <span className="text-zinc-300">{dateTime(trade.openedAt)}</span>
                      <span className="text-[11px] text-zinc-500">{trade.status === "OPEN" ? "Open" : trade.exitReason ?? "Closed"}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">{price(trade.entry, digits)}</span>
                    <span className={cn("font-mono tabular-nums", trade.pnl > 0 ? "text-emerald-300" : trade.pnl < 0 ? "text-rose-300" : "text-zinc-300")}>{money(trade.pnl)}</span>
                    <button
                      type="button"
                      className="text-[11px] text-brand-300 hover:underline"
                      aria-expanded={chartFor === trade.id}
                      onClick={() => setChartFor((current) => (current === trade.id ? null : trade.id))}
                    >
                      {chartFor === trade.id ? "Hide" : "Chart"}
                    </button>
                  </li>
                  {chartFor === trade.id && (
                    <li className="pb-3">
                      <TradeChart
                        timeframe={TRADE_TIMEFRAME[deployment.entryTimeframe] ?? "1h"}
                        trade={{
                          symbol: trade.symbol,
                          direction: trade.side === "Long" ? "long" : "short",
                          entry: { time: trade.openedAt, price: trade.entry },
                          exit: trade.status === "CLOSED" && trade.closedAt ? { time: trade.closedAt, price: trade.current } : null,
                          stop: trade.stop,
                          target: trade.target,
                          decimals: digits,
                        }}
                      />
                    </li>
                  )}
                </Fragment>
              ))}
            </ul>
          )}
        </section>
        <section className="panel">
          <PanelTitle title={`Its signals on ${market}`} subtitle="The latest ten, and what was done with each" />
          {marketSignals.length === 0 ? (
            <p className="mt-3 text-[12px] text-zinc-500">No signals on {market} yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-zinc-900">
              {marketSignals.map((signal) => (
                <li key={signal.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-[12px]">
                  <span className="flex items-center gap-2">
                    <span className={signal.direction === "BUY" ? "text-emerald-300" : "text-rose-300"}>{signal.direction === "BUY" ? "▲ Buy" : "▼ Sell"}</span>
                    <span className="text-zinc-300">{dateTime(signal.signalTime)}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                    {price(signal.entryReference, digits)} · stop {price(signal.stopLoss, digits)}
                  </span>
                  <span className="text-[11px] text-zinc-400">{signal.status === "FILLED" ? "Traded" : signal.status === "SKIPPED" ? `Skipped${signal.statusReason ? `: ${signal.statusReason}` : ""}` : "Signal"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function FocusedAnalysis({ deployment }: { deployment: Deployment }) {
  const { detail, error } = useFocusedDeployment(deployment.id);
  if (detail) return <Analysis detail={detail} />;
  return error ? (
    <p className="rounded-xl border border-rose-400/30 bg-rose-950/20 px-3 py-2 text-[12px] text-rose-200" role="alert">{error}</p>
  ) : (
    <div className="h-64 animate-pulse rounded-2xl bg-zinc-900/60" aria-label="Loading" />
  );
}
