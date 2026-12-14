"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { TradeLog } from "@trademind/shared/prop/simulate";
import { decodeTradeLog } from "@trademind/shared/prop/simulate";
import { accountSimulation } from "@trademind/shared/tester/account-sim";
import { PanelTitle } from "../pages/shared";

const money = (value: number) => `${value < 0 ? "−" : ""}$${Math.abs(value).toLocaleString("en-US")}`;
const pct = (value: number) => `${value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}%`;
const chance = (value: number) => (value > 0 && value < 1 ? "under 1%" : `${Math.round(value)}%`);

/**
 * "What would this have meant for an account of my size?": the test's own
 * trades replayed at a chosen balance and risk per trade (see account-sim.mjs).
 * Free accounts see the typical year; Pro adds the bad-case numbers.
 */
export function AccountSimulator({ tradeLog, full }: { tradeLog: TradeLog | null | undefined; full: boolean }) {
  const [balance, setBalance] = useState(1000);
  const [risk, setRisk] = useState(1);
  const trades = useMemo(() => decodeTradeLog(tradeLog), [tradeLog]);
  const sim = useMemo(() => accountSimulation({ trades, balance: Math.max(1, balance), riskPercent: Math.max(0.05, risk) }), [trades, balance, risk]);
  if (!sim) return null;
  const input = "h-9 w-28 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100";
  const row = "flex justify-between gap-4 border-b border-zinc-800/70 py-2 text-[12px]";
  return (
    <section className="panel" aria-label="Account size simulator">
      <PanelTitle title="What this would mean for your account" subtitle="The test's own trades replayed at your balance and risk per trade. Past trades, not a forecast." />
      <div className="mt-3 flex flex-wrap gap-4">
        <label className="text-[12px] text-zinc-300">
          Account balance ($)
          <input className={`${input} mt-1 block`} type="number" min={1} step={100} value={balance} onChange={(event) => setBalance(Number(event.target.value))} />
        </label>
        <label className="text-[12px] text-zinc-300">
          Risk per trade (%)
          <input className={`${input} mt-1 block`} type="number" min={0.05} max={10} step={0.25} value={risk} onChange={(event) => setRisk(Number(event.target.value))} />
        </label>
      </div>
      <div className="mt-3">
        <p className={row}>
          <span className="text-zinc-400">After a year, typically</span>
          <span className="text-zinc-100">{money(sim.yearMedian)}</span>
        </p>
        <p className={row}>
          <span className="text-zinc-400">Worst real month in this test</span>
          <span className={sim.worstActualMonthMoney < 0 ? "text-rose-300" : "text-zinc-100"}>{money(sim.worstActualMonthMoney)} ({pct(sim.worstActualMonthPct)})</span>
        </p>
        {full ? (
          <>
            <p className={row}>
              <span className="text-zinc-400">After a year, a bad one (1 in 20) / a good one (1 in 20)</span>
              <span className="text-zinc-100">{money(sim.yearBad)} / {money(sim.yearGood)}</span>
            </p>
            <p className={row}>
              <span className="text-zinc-400">Worst month of a bad year (1 in 20)</span>
              <span className="text-rose-300">{money(sim.badMonthMoney)} ({pct(sim.badMonthPct)})</span>
            </p>
            <p className={row}>
              <span className="text-zinc-400">Chance of a {sim.drawdownLimitPct}% drop from a peak within the year</span>
              <span className="text-zinc-100">{chance(sim.chanceHitDrawdownLimitPct)}</span>
            </p>
            <p className={row}>
              <span className="text-zinc-400">Chance of losing half the account</span>
              <span className="text-zinc-100">{chance(sim.chanceHalvedPct)}</span>
            </p>
            <p className={row}>
              <span className="text-zinc-400">Chance of ending the year below where you started</span>
              <span className="text-zinc-100">{chance(sim.chanceDownAfterYearPct)}</span>
            </p>
          </>
        ) : (
          <p className="mt-3 text-[12px] text-zinc-400">
            The bad-year range, the chance of a {sim.drawdownLimitPct}% drop and the chance of losing half the account are in Pro. <Link href="/billing" className="font-semibold text-brand-300 hover:underline">See Pro</Link>
          </p>
        )}
      </div>
      <p className="mt-3 text-[11px] leading-4 text-zinc-500">
        About {sim.tradesPerMonth} trades a month over {sim.monthsTested} month{sim.monthsTested === 1 ? "" : "s"} of results, {sim.runs.toLocaleString("en-US")} reshuffled years. Costs are already inside each trade. Real accounts can do worse: slippage, gaps and your own decisions are not in a replay.
      </p>
    </section>
  );
}
