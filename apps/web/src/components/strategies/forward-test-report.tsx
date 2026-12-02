import type { ForwardTestReport } from "@trademind/shared/strategy-runner/forward-report";
import { ratio, signedR } from "@/lib/client/format";
import { cn } from "../ui/button";

// "Forward test vs test": the running strategy's live results beside the test
// of the same rules, with how far the sample has to go before it means much.

const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value)}%`);

function Row({ label, live, test }: { label: string; live: string; test: string }) {
  return (
    <tr>
      <th scope="row" className="py-1 pr-3 text-left text-[10px] font-normal text-zinc-500">{label}</th>
      <td className="py-1 pr-3 text-right font-mono text-[12px] tabular-nums text-zinc-100">{live}</td>
      <td className="py-1 text-right font-mono text-[12px] tabular-nums text-zinc-400">{test}</td>
    </tr>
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
        <table className="mt-2 w-full">
          <thead>
            <tr>
              <th className="pb-1 text-left text-[10px] font-normal text-zinc-600"><span className="sr-only">Measure</span></th>
              <th className="pb-1 pr-3 text-right text-[10px] font-medium text-zinc-400">Live</th>
              <th className="pb-1 text-right text-[10px] font-medium text-zinc-500">Test</th>
            </tr>
          </thead>
          <tbody>
            <Row label="Trades" live={String(live.trades)} test={backtest.trades === null ? "–" : String(backtest.trades)} />
            <Row label="Win rate" live={percent(live.winRatePct)} test={percent(backtest.winRatePct)} />
            <Row
              label="Average per trade"
              live={signedR(live.avgR)}
              test={`${signedR(backtest.avgR)}${backtest.ciLowR !== null && backtest.ciHighR !== null ? ` (${signedR(backtest.ciLowR)} to ${signedR(backtest.ciHighR)})` : ""}`}
            />
            <Row label="Profit factor" live={ratio(live.profitFactor)} test={ratio(backtest.profitFactor)} />
          </tbody>
        </table>
      )}
    </section>
  );
}
