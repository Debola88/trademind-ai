"use client";

import { useState } from "react";
import Link from "next/link";
import { Activity, Gauge, LineChart, Wallet } from "lucide-react";
import { getInstrument } from "@trademind/shared/instruments/registry";
import type { DeploymentDetail } from "@/lib/client/strategies-api";
import { dateTime, price, signedR } from "@/lib/client/format";
import { CandlestickChartView, MetricCard, PanelTitle } from "@/components/pages/shared";
import { ForwardTestReportCard } from "@/components/strategies/forward-test-report";
import { cn } from "@/components/ui/button";
import { MarketCard } from "./strategy-checks";
import { ChallengeMeters } from "@/components/strategies/prop-progress";
import { StrategyHealthCard } from "@/components/strategies/strategy-health-card";

// Overview for one of the user's running strategies: how it is doing, a chart
// of one of its markets with that market's latest check, its forward test
// against its test, and its open trades.

const CHART_TIMEFRAME: Record<string, string> = { M15: "15m", H1: "1H", H4: "4H", D1: "1D" };
const money = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}$${Math.abs(value).toFixed(2)}`;

export function StrategyOverview({ detail }: { detail: DeploymentDetail }) {
  const { deployment, trades, performance, forwardTest, checks } = detail;
  const [market, setMarket] = useState(deployment.instruments[0] ?? "EUR/USD");
  const open = trades.filter((trade) => trade.status === "OPEN");
  const openPnl = open.reduce((sum, trade) => sum + trade.pnl, 0);
  const setups = checks.filter((check) => check.setup).length;
  const now = Date.now();

  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Open trades"
          value={String(open.length)}
          icon={Wallet}
          tone="blue"
          foot={deployment.mode === "signals" ? "Signals only: no trades are opened" : "Paper money, by its rules"}
        />
        <MetricCard label="Open P&L" value={money(openPnl)} icon={Activity} tone={openPnl >= 0 ? "green" : "amber"} foot="Marked at the latest closed candle" />
        <MetricCard
          label="Closed trades"
          value={String(performance?.closedTrades ?? 0)}
          icon={LineChart}
          tone="purple"
          foot={performance?.avgR == null ? "No closed trades yet" : `${signedR(performance.avgR)} a trade on average`}
        />
        <MetricCard
          label="Setups now"
          value={`${setups} of ${deployment.instruments.length}`}
          icon={Gauge}
          tone="amber"
          foot={forwardTest && deployment.mode !== "signals" ? `Forward test: ${Math.min(forwardTest.live.trades, forwardTest.targetTrades)} of ${forwardTest.targetTrades} trades` : "Markets with a setup on the latest candle"}
        />
      </div>

      {deployment.propChallenge && detail.challenge && (
        <section className="panel" aria-label="Prop challenge">
          <PanelTitle
            title={`${deployment.propChallenge.ruleset.name} · ${detail.challenge.phaseName}`}
            subtitle={detail.challenge.targetReached ? "Target reached: the strategy was paused to protect it." : "Kept inside the firm's limits by Challenge Guard"}
          />
          <div className="mt-3"><ChallengeMeters state={detail.challenge} /></div>
        </section>
      )}

      <section className="panel">
        <PanelTitle
          title="Its markets"
          subtitle={`${deployment.entryTimeframe} chart of each market it runs on, with what its newest candle showed`}
          action={
            deployment.instruments.length > 1 ? (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Market">
                {deployment.instruments.map((symbol) => (
                  <button
                    key={symbol}
                    type="button"
                    aria-pressed={market === symbol}
                    onClick={() => setMarket(symbol)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-mono text-[11px]",
                      market === symbol ? "border-brand-300/50 bg-brand-300/10 text-brand-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200",
                    )}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
        <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
          <CandlestickChartView pair={market} timeframe={CHART_TIMEFRAME[deployment.entryTimeframe] ?? "1H"} />
          <MarketCard symbol={market} check={checks.find((check) => check.symbol === market)} deployment={deployment} now={now} />
        </div>
      </section>

      <div className="grid gap-3 xl:grid-cols-2">
        <section className="panel">
          <PanelTitle title="Forward test" subtitle="Its live results beside the test of the same rules" />
          {forwardTest && deployment.mode !== "signals" ? (
            <ForwardTestReportCard report={forwardTest} />
          ) : (
            <p className="mt-3 text-[12px] leading-5 text-zinc-400">
              This strategy runs in signals mode, so it opens no trades to compare. Switch it to “Forward test (paper)” in{" "}
              <Link href={`/strategies?open=${deployment.id}`} className="text-brand-300 hover:underline">My Strategies</Link>.
            </p>
          )}
        </section>
        <section className="panel">
          <PanelTitle
            title="Open trades"
            subtitle="Paper trades it has open now"
            action={<Link href="/positions" className="text-[11px] text-brand-300 hover:underline">All positions</Link>}
          />
          {open.length === 0 ? (
            <p className="mt-3 text-[12px] text-zinc-500">No open trades. It opens one when its rules hold on a closed candle.</p>
          ) : (
            <ul className="mt-2 divide-y divide-zinc-900">
              {open.map((trade) => {
                const digits = getInstrument(trade.symbol)?.priceDecimals ?? 5;
                return (
                  <li key={trade.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-[12px]">
                    <span className="flex items-center gap-2">
                      <span className={trade.side === "Long" ? "text-emerald-300" : "text-rose-300"}>{trade.side === "Long" ? "▲" : "▼"}</span>
                      <span className="font-mono text-zinc-100">{trade.symbol}</span>
                      <span className="text-zinc-500">{dateTime(trade.openedAt)}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {price(trade.entry, digits)} · stop {price(trade.stop, digits)}
                    </span>
                    <span className={cn("font-mono tabular-nums", trade.pnl > 0 ? "text-emerald-300" : trade.pnl < 0 ? "text-rose-300" : "text-zinc-300")}>
                      {money(trade.pnl)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Every running strategy's health, right under this one's forward test. */}
      <StrategyHealthCard />
    </div>
  );
}
