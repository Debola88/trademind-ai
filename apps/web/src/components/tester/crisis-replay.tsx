"use client";

import { useMemo } from "react";
import type { TradeLog } from "@trademind/shared/prop/simulate";
import { decodeTradeLog } from "@trademind/shared/prop/simulate";
import { crisisReplay } from "@trademind/shared/backtest/crisis-replay";
import { PanelTitle } from "../pages/shared";

const r = (value: number | null) => (value === null ? "—" : `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}R`);

/** How the tested trades did through well-known stress periods, from the report's own trade log. */
export function CrisisReplay({ tradeLog }: { tradeLog: TradeLog | null | undefined }) {
  const result = useMemo(() => crisisReplay(decodeTradeLog(tradeLog)), [tradeLog]);
  if (result.rows.length === 0) return null;
  const covered = result.rows.filter((row) => row.status !== "not_covered");
  return (
    <section className="panel" aria-label="Stress periods">
      <PanelTitle title="Through market stress" subtitle="How the tested trades did in well-known stress periods the test's history reaches. Dates are approximate." />
      {!result.spanned ? (
        <p className="mt-2 text-[12px] text-zinc-400">This test&apos;s history does not reach any of these periods. Pro tests cover up to 10 years, which includes several.</p>
      ) : (
        <table className="mt-3 w-full text-[12px]">
          <thead>
            <tr className="text-left text-[11px] text-zinc-500">
              <th className="py-1 font-normal">Period</th>
              <th className="py-1 text-right font-normal">Trades</th>
              <th className="py-1 text-right font-normal">Result</th>
              <th className="py-1 text-right font-normal">Worst drop</th>
              <th className="py-1 pl-3 font-normal">How it went</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900">
            {covered.map((row) => (
              <tr key={row.id}>
                <td className="py-1.5 text-zinc-200">{row.label}{row.status === "partly" && <span className="text-zinc-500"> (partly covered)</span>}</td>
                <td className="py-1.5 text-right tabular-nums text-zinc-300">{row.trades}</td>
                <td className={`py-1.5 text-right tabular-nums ${row.totalR !== null && row.totalR < 0 ? "text-rose-300" : "text-zinc-200"}`}>{r(row.totalR)}</td>
                <td className="py-1.5 text-right tabular-nums text-zinc-300">{r(row.worstDropR)}</td>
                <td className={`py-1.5 pl-3 ${row.verdict === "struggled" ? "text-rose-300" : "text-zinc-400"}`}>
                  {row.verdict === "struggled" ? "Struggled" : row.verdict === "no_trades" ? "No trades" : "Held up"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-[11px] leading-4 text-zinc-500">
        {result.rows.length - covered.length > 0 ? `${result.rows.length - covered.length} more period${result.rows.length - covered.length === 1 ? " is" : "s are"} outside this test's history. ` : ""}
        A strategy that held up in past stress can still fail in the next one; one that struggled shows where it is weak.
      </p>
    </section>
  );
}
