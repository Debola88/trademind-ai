import type { ForwardTestReport } from "@trademind/shared/strategy-runner/forward-report";
import { ratio, signedR } from "@/lib/client/format";
import { cn } from "../ui/button";

// "Forward test vs test": the running strategy's live results beside the test
// of the same rules, with how far the sample has to go before it means much.

const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value)}%`);

/**
 * One measure, live beside its test. A card rather than a table row, so it
 * stacks on a phone and sits in a grid wherever there is room.
 */
function Measure({ label, live, test, range }: { label: string; live: string; test: string; range?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/40 px-3 py-2.5">
      <dt className="text-[10px] uppercase tracking-[0.12em] text-zinc-500">{label}</dt>
      <dd className="mt-1.5 flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[10px] text-zinc-500">Live</span>
          <span className="block truncate font-mono text-[15px] tabular-nums text-zinc-50">{live}</span>
        </span>
        <span className="min-w-0 text-right">
          <span className="block text-[10px] text-zinc-500">Test</span>
          <span className="block truncate font-mono text-[13px] tabular-nums text-zinc-400">{test}</span>
        </span>
      </dd>
      {range && <p className="mt-1 text-right font-mono text-[10px] tabular-nums text-zinc-600">range {range}</p>}
    </div>
  );
}

export function ForwardTestReportCard({ report }: { report: ForwardTestReport }) {
  const { live, backtest } = report;
  return (
    <section className="mt-3 rounded-lg border border-zinc-800 p-3" aria-label="Forward test compared with the test">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[12px] font-medium text-zinc-200">Forward test vs test</h3>
        <span className="font-mono text-[10px] tabular-nums text-zinc-500">
          {Math.min(live.trades, report.targetTrades)} of {report.targetTrades} trades
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={report.targetTrades} aria-valuenow={Math.min(live.trades, report.targetTrades)} aria-label="Closed trades towards a meaningful sample">
        <div className="h-full rounded-full bg-brand-300 transition-[width]" style={{ width: `${Math.round(report.progress * 100)}%` }} />
      </div>
      <p
        className={cn(
          "mt-2.5 text-[11px] leading-5",
          report.tone === "positive" ? "text-emerald-200" : report.tone === "negative" ? "text-rose-200" : "text-zinc-400",
        )}
      >
        {report.verdict}
      </p>
      {backtest && (
        // Lays out by the card's own width (container query), not the screen's:
        // the same report sits in narrow and wide panels.
        <div className="@container mt-3">
          <dl className="grid grid-cols-1 gap-2 @[22rem]:grid-cols-2 @[44rem]:grid-cols-4">
            <Measure label="Trades" live={String(live.trades)} test={backtest.trades === null ? "–" : String(backtest.trades)} />
            <Measure label="Win rate" live={percent(live.winRatePct)} test={percent(backtest.winRatePct)} />
            <Measure
              label="Average per trade"
              live={signedR(live.avgR)}
              test={signedR(backtest.avgR)}
              range={backtest.ciLowR !== null && backtest.ciHighR !== null ? `${signedR(backtest.ciLowR)} to ${signedR(backtest.ciHighR)}` : undefined}
            />
            <Measure label="Profit factor" live={ratio(live.profitFactor)} test={ratio(backtest.profitFactor)} />
          </dl>
        </div>
      )}
    </section>
  );
}
