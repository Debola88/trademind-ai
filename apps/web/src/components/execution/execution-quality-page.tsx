"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ExecutionQuality, QualitySummary } from "@trademind/shared/execution/quality";
import { apiCall, ApiError } from "@/lib/client/http";
import { PanelTitle, cx } from "../pages/shared";
import { StackTable } from "../ui/stack-table";

type Load = { name: "loading" } | { name: "locked" } | { name: "error"; message: string } | { name: "ready"; report: ExecutionQuality };

/** The hour-of-day table needs enough fills to spread across the day. */
const HOURLY_MIN_FILLS = 100;

/** Below this many fills an average swings too much to judge a broker by. */
const FEW_FILLS = 10;

const signed = (value: number | null, digits: number, unit = "") =>
  value === null ? "–" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}${unit}`;
const share = (value: number | null) => (value === null ? "–" : `${value.toFixed(0)}%`);
/** Slippage colour: positive costs the trader (red), negative helps (green). */
const costTone = (value: number | null) => (value === null || Math.abs(value) < 1e-9 ? "text-zinc-300" : value > 0 ? "text-rose-300" : "text-emerald-300");

function Tile({ label, value, tone, foot }: { label: string; value: string; tone?: string; foot?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-[10px] tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className={cx("mt-1 font-mono text-[17px] font-medium tabular-nums", tone ?? "text-zinc-100")}>{value}</p>
      {foot && <p className="mt-0.5 text-[10px] leading-4 text-zinc-500">{foot}</p>}
    </div>
  );
}

function SummaryTable({ rows, first }: { rows: Array<QualitySummary & { key: string; label: string; extra?: string }>; first: string }) {
  return (
    <StackTable className="w-full text-[12px]">
      <thead>
        <tr className="text-left text-[10px] text-zinc-500">
          <th className="py-1.5 pr-2 font-medium">{first}</th>
          <th className="py-1.5 pr-2 text-right font-medium">Fills</th>
          <th className="py-1.5 pr-2 text-right font-medium">Avg slippage</th>
          <th className="py-1.5 pr-2 text-right font-medium">Of the risk</th>
          <th className="py-1.5 pr-2 text-right font-medium">Worse / better</th>
          <th className="py-1.5 text-right font-medium">Worst fill</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-900">
        {rows.map((row) => (
          <tr key={row.key}>
            <td className="py-1.5 pr-2 text-zinc-200">
              {row.label}
              {row.extra && <span className="block text-[10px] text-zinc-500">{row.extra}</span>}
            </td>
            <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{row.fills}</td>
            <td className={cx("py-1.5 pr-2 text-right font-mono tabular-nums", costTone(row.avgPips))}>{signed(row.avgPips, 2, " pips")}</td>
            <td className={cx("py-1.5 pr-2 text-right font-mono tabular-nums", costTone(row.avgR))}>{signed(row.avgR, 3, "R")}</td>
            <td className="py-1.5 pr-2 text-right font-mono tabular-nums text-zinc-400">{share(row.worsePct)} / {share(row.betterPct)}</td>
            <td className={cx("py-1.5 text-right font-mono tabular-nums", costTone(row.worst?.r ?? null))}>{row.worst ? signed(row.worst.r, 3, "R") : "–"}</td>
          </tr>
        ))}
      </tbody>
    </StackTable>
  );
}

/**
 * What the brokers actually gave: each fill against the price the order was
 * sized on, per account, market and hour, and orders the broker refused.
 */
export function ExecutionQualityPage() {
  const [load, setLoad] = useState<Load>({ name: "loading" });

  useEffect(() => {
    let live = true;
    apiCall<{ report: ExecutionQuality }>("/api/execution/quality").then(
      (result) => live && setLoad({ name: "ready", report: result.report }),
      (cause) => {
        if (!live) return;
        if (cause instanceof ApiError && cause.code === "PRO_FEATURE") setLoad({ name: "locked" });
        else setLoad({ name: "error", message: cause instanceof Error ? cause.message : "The execution report could not be loaded." });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (load.name === "loading") return <div className="h-64 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/40" aria-label="Loading the execution report" />;
  if (load.name === "locked") {
    return (
      <section className="panel">
        <PanelTitle title="Execution quality" subtitle="What your broker really gives you, measured on every order." />
        <p className="text-[13px] leading-6 text-zinc-300">
          Slippage quietly turns winning strategies into losing ones. This report measures every fill against the price your order was sized on, per broker
          account, market and hour of day, so you can see which broker and which hours cost you the most.
        </p>
        <Link href="/billing" className="mt-4 inline-block rounded-md bg-brand-300 px-4 py-2 text-[13px] font-semibold text-zinc-950 hover:bg-brand-200">Upgrade to Pro</Link>
      </section>
    );
  }
  if (load.name === "error") return <section className="panel"><p className="text-[12px] text-rose-300" role="alert">{load.message}</p></section>;
  return <ExecutionQualityView report={load.report} />;
}

/** The report itself (rendered directly in tests). */
export function ExecutionQualityView({ report }: { report: ExecutionQuality }) {
  const overall = report.overall;
  if (overall.fills === 0 && !report.accounts.some((account) => account.failed > 0)) {
    return (
      <section className="panel">
        <PanelTitle title="Execution quality" subtitle="Each fill against the price the order was sized on." />
        <p className="text-[12px] leading-6 text-zinc-400">
          No filled broker orders yet. Once a strategy trades through a <Link href="/settings#connections" className="text-brand-300 hover:underline">connected broker account</Link>, every fill is measured here.
        </p>
      </section>
    );
  }

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="All your fills"
          subtitle="Positive slippage cost you (paid more to buy, got less to sell); negative means the broker gave a better price than planned."
        />
        {overall.fills < FEW_FILLS && (
          <p className="mb-3 rounded-md border border-amber-500/25 bg-amber-950/20 p-2.5 text-[11px] leading-5 text-amber-100">
            Only {overall.fills} fills so far: too few to judge a broker by. The averages settle after a few dozen.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <Tile label="Fills measured" value={String(overall.fills)} />
          <Tile label="Avg slippage" value={signed(overall.avgPips, 2, " pips")} tone={costTone(overall.avgPips)} />
          <Tile label="Of the risk per trade" value={signed(overall.avgR, 3, "R")} tone={costTone(overall.avgR)} foot="what slippage takes from each trade's result" />
          <Tile label="Worse than planned" value={share(overall.worsePct)} foot={`better ${share(overall.betterPct)}`} />
          <Tile label="Send to fill" value={overall.medianSeconds === null ? "–" : `${overall.medianSeconds.toFixed(1)} s`} foot="median" />
          <Tile label="Worst fill" value={overall.worst ? signed(overall.worst.r, 3, "R") : "–"} tone={costTone(overall.worst?.r ?? null)} foot={overall.worst ? `${overall.worst.symbol} · ${overall.worst.filledAt.slice(0, 10)}` : undefined} />
        </div>
        {report.comparison && (
          <p className="mt-3 rounded-md border border-zinc-800 p-2.5 text-[12px] leading-5 text-zinc-200">
            <strong>{report.comparison.worst}</strong> costs you about <strong>{report.comparison.extraR.toFixed(3)}R more per trade</strong> than{" "}
            <strong>{report.comparison.best}</strong>. Over 100 trades that is {(report.comparison.extraR * 100).toFixed(1)}R.
          </p>
        )}
      </section>

      <section className="panel">
        <PanelTitle title="By broker account" subtitle="Fills, and orders the broker refused out of those sent to it." />
        <SummaryTable
          first="Account"
          rows={report.accounts.map((account) => ({
            ...account,
            key: account.connectionId,
            label: account.account,
            extra: account.failedPct === null ? undefined : `${account.failed} refused (${account.failedPct.toFixed(0)}% of orders sent)${account.fills < FEW_FILLS ? " · few fills yet" : ""}`,
          }))}
        />
      </section>

      <div className="grid gap-3 xl:grid-cols-2">
        <section className="panel">
          <PanelTitle title="By market" subtitle="Some markets fill worse than others on the same account." />
          <SummaryTable first="Market" rows={report.markets.map((market) => ({ ...market, key: market.symbol, label: market.symbol }))} />
        </section>
        <section className="panel">
          <PanelTitle title="By hour (UTC)" subtitle="Fills around the open, the close and news hours often cost more." />
          {overall.fills < HOURLY_MIN_FILLS ? (
            <p className="px-1 py-3 text-[12px] text-zinc-400">
              Shown once you have {HOURLY_MIN_FILLS} fills ({overall.fills} so far). With only one or two fills in an hour, an average says nothing about the hour.
            </p>
          ) : (
            <SummaryTable first="Hour" rows={report.hours.map((hour) => ({ ...hour, key: String(hour.hour), label: `${String(hour.hour).padStart(2, "0")}:00` }))} />
          )}
        </section>
      </div>

      <p className="micro-disclaimer">
        Measured against the broker&apos;s own price at the moment each order was sized and sent. Orders placed before this report existed may include time spent
        waiting for your approval. Spreads are already in those prices; commission is not included.
      </p>
    </div>
  );
}
