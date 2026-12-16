"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { AdminStrategyRow } from "@trademind/api/lib/admin/strategies";
import type { StrategyReport } from "@trademind/shared/backtest/report";
import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { describeStrategy } from "@/lib/builder/definition";
import type { CurvePoint } from "@/lib/tester/format";
import { Button } from "../ui/button";
import { ReportView } from "../tester/report-view";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { dateTime, day, num, pct, Pill, rValue, Section } from "./admin-format";

/** The server's own re-run of a test (see verified-test.ts). */
type ServerCheck = { tradeCount: number | null; avgR: number | null; profitFactor: number | null; gatePassed: boolean | null; testedAt: string; verified: true };
type Run = {
  id: string;
  version_id: string;
  pairs: string[];
  status: string;
  created_at: string;
  completed_at: string | null;
  report: (StrategyReport & { curve?: CurvePoint[]; serverCheck?: ServerCheck }) | null;
};

/** The author's report differs from the server's re-run by more than data moving on would explain. */
function reportDiffers(report: StrategyReport, check: ServerCheck) {
  const trades = report.tradeCount ?? 0;
  const tradeGap = Math.abs(trades - (check.tradeCount ?? 0)) > Math.max(3, trades * 0.05);
  const rGap = report.pooled?.avgR != null && check.avgR != null && Math.abs(report.pooled.avgR - check.avgR) > 0.05;
  return tradeGap || rGap;
}
type Detail = {
  strategy: AdminStrategyRow;
  definition: unknown;
  versions: Array<{ id: string; created_at: string; current: boolean; definition?: unknown }>;
  runs: Run[];
  deployments: Array<{ id: string; name: string; mode: string; status: string; instruments: string[]; created_at: string }>;
  trades: Array<{ source: string; symbol: string; direction: string; status: string; pnl: number | null; risk: number | null; exit_reason: string | null; opened: string }>;
};

export function StrategyDetailPage({ id, canCopy }: { id: string; canCopy: boolean }) {
  const call = useAdminApi();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [version, setVersion] = useState(0);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    call<Detail>(`/api/admin/strategies/${id}`).then((result) => {
      setData(result);
      setOpenRun((current) => current ?? result.runs.find((run) => run.status === "completed")?.id ?? null);
    }, (cause) => setError(cause instanceof Error ? cause.message : "This strategy could not be loaded."));
  }, [call, id, version]);

  async function verify() {
    setVerifying(true);
    setNotice("");
    try {
      await call(`/api/admin/strategies/${id}/verify`, { method: "POST" });
      setNotice("Verified: CorraTrade ran the latest test again on its own servers. The numbers below are its own.");
      setVersion((value) => value + 1);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "The test could not be verified right now.");
    } finally {
      setVerifying(false);
    }
  }

  if (error) return <p className="text-[12px] text-rose-300" role="alert">{error}</p>;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-zinc-900/50" />;
  const { strategy } = data;
  const parsed = validateStrategy(data.definition, { crossMarket: true });
  const summary = parsed.valid ? describeStrategy(parsed.definition) : ["These rules no longer pass validation, so they cannot be summarised."];
  const shown = data.runs.find((run) => run.id === openRun);
  const live = data.trades.filter((trade) => trade.pnl !== null && trade.risk);
  const testVsLive = strategy.test && strategy.live.trades > 0;

  return (
    <div className="space-y-4">
      <Link href="/admin/strategies" className="inline-flex items-center gap-1 text-[12px] text-zinc-400 hover:text-zinc-100"><ArrowLeft size={12} /> Strategies</Link>
      <AdminHeading
        title={strategy.name}
        description={`By ${strategy.ownerUsername ? `@${strategy.ownerUsername}` : strategy.ownerEmail} · ${strategy.timeframe ?? "?"} entries · created ${day(strategy.createdAt)} · last edited ${day(strategy.updatedAt)}`}
        actions={
          <span className="flex gap-2">
            <Link href={`/admin/users/${strategy.ownerId}`} className="inline-flex items-center rounded-md border border-zinc-700 px-2.5 py-1 text-[12px] text-zinc-200 hover:border-zinc-500">Owner&apos;s account</Link>
            {canCopy && (
              <Button size="sm" onClick={() => call<{ strategy: { id: string } }>(`/api/admin/strategies/${id}`, { method: "POST", body: { action: "copy" } }).then(
                () => setNotice("Copied to your own strategies. Open the Strategy Tester to test it; the owner's records are not touched."),
                (cause) => setNotice(cause instanceof Error ? cause.message : "It could not be copied."),
              )}>Copy to my strategies</Button>
            )}
          </span>
        }
      />
      {notice && <p className="rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-[12px] text-zinc-200" role="status">{notice}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Rules" actions={<button type="button" onClick={() => setShowJson((value) => !value)} className="text-[11px] text-brand-300 hover:underline">{showJson ? "Plain English" : "Exact rules (JSON)"}</button>}>
          {showJson ? (
            <pre className="max-h-96 overflow-auto rounded-md bg-zinc-950 p-3 text-[11px] leading-4 text-zinc-300">{JSON.stringify(data.definition, null, 2)}</pre>
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-[12px] leading-5 text-zinc-200">{summary.map((line, index) => <li key={index}>{line}</li>)}</ul>
          )}
        </Section>
        <Section title="Tested vs live">
          {!strategy.test ? (
            <p className="text-[12px] text-zinc-500">Never tested.</p>
          ) : !strategy.test.verified ? (
            <div className="text-[12px] leading-5 text-zinc-300">
              <p>
                The latest test has not been verified. Its numbers were worked out in the author&apos;s browser, which could send made-up results, so they are
                not shown here.
              </p>
              <Button size="sm" className="mt-2" onClick={() => void verify()} disabled={verifying}>
                {verifying ? "Running the test again… (up to 40 s)" : "Verify: run the test again on CorraTrade"}
              </Button>
            </div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 text-left font-medium"></th><th className="py-1 text-right font-medium">Test</th><th className="py-1 text-right font-medium">Live</th></tr></thead>
              <tbody className="divide-y divide-zinc-900 font-mono tabular-nums">
                <tr><td className="py-1.5 font-sans text-zinc-400">Trades</td><td className="text-right">{strategy.test.trades}</td><td className="text-right">{strategy.live.trades}</td></tr>
                <tr><td className="py-1.5 font-sans text-zinc-400">Win rate</td><td className="text-right">{pct(strategy.test.winRatePct)}</td><td className="text-right">{pct(strategy.live.winRatePct)}</td></tr>
                <tr><td className="py-1.5 font-sans text-zinc-400">Average R</td><td className="text-right">{rValue(strategy.test.avgR)}</td><td className="text-right">{rValue(strategy.live.avgR)}</td></tr>
                <tr><td className="py-1.5 font-sans text-zinc-400">Profit factor</td><td className="text-right">{num(strategy.test.profitFactor)}</td><td className="text-right">—</td></tr>
              </tbody>
            </table>
          )}
          {strategy.test?.verified && <p className="mt-2 text-[11px] text-emerald-300/90">Test numbers verified by CorraTrade{strategy.test.verifiedAt ? ` on ${day(strategy.test.verifiedAt)}` : ""}.</p>}
          {strategy.test && !strategy.test.current && <p className="mt-2 text-[11px] text-amber-300">The rules were edited after this test, so the test describes an earlier version.</p>}
          {strategy.test?.verified && !strategy.test.trusted && <p className="mt-2 text-[11px] text-zinc-500">Fewer than 30 test trades: these numbers can easily be luck.</p>}
          {testVsLive && live.length < 20 && <p className="mt-2 text-[11px] text-zinc-500">Live results are from {live.length} trades, too few to compare with the test yet.</p>}
          <p className="mt-3 text-[11px] text-zinc-500">{strategy.live.running} running · {data.deployments.length} deployment{data.deployments.length === 1 ? "" : "s"} in total · {data.versions.length} version{data.versions.length === 1 ? "" : "s"} of the rules</p>
        </Section>
      </div>

      <VersionHistory versions={data.versions} />

      <Section title={`Tests (${data.runs.length})`}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {data.runs.length === 0 && <p className="text-[12px] text-zinc-500">No tests yet.</p>}
          {data.runs.map((run) => (
            <button key={run.id} type="button" onClick={() => setOpenRun(run.id)} disabled={run.status !== "completed"}
              className={`rounded-md border px-2 py-1 text-[11px] ${openRun === run.id ? "border-brand-300/60 text-zinc-100" : "border-zinc-800 text-zinc-400 hover:border-zinc-600"} disabled:opacity-40`}>
              {dateTime(run.created_at)} · {run.pairs.join(", ")} · {run.status === "completed" ? `${run.report?.tradeCount ?? 0} trades` : run.status}
              {data.versions.find((item) => item.id === run.version_id)?.current ? "" : " · older rules"}
              {run.report?.serverCheck ? (reportDiffers(run.report, run.report.serverCheck) ? " · ⚠ differs from re-run" : " · verified") : ""}
            </button>
          ))}
        </div>
        {shown?.report && (
          <>
            {shown.report.serverCheck ? (
              reportDiffers(shown.report, shown.report.serverCheck) ? (
                <p className="mb-3 rounded-md border border-rose-400/30 bg-rose-950/20 p-2.5 text-[12px] leading-5 text-rose-100" role="alert">
                  This report does not match CorraTrade&apos;s own re-run: the author&apos;s browser reported {shown.report.tradeCount} trades at {rValue(shown.report.pooled?.avgR ?? null)},
                  the server found {shown.report.serverCheck.tradeCount ?? 0} at {rValue(shown.report.serverCheck.avgR)}. Trust the server&apos;s numbers; the report
                  below may have been altered.
                </p>
              ) : (
                <p className="mb-3 text-[11px] text-emerald-300/90">
                  Matches CorraTrade&apos;s own re-run ({shown.report.serverCheck.tradeCount ?? 0} trades, {rValue(shown.report.serverCheck.avgR)}). The full report below was
                  worked out in the author&apos;s browser.
                </p>
              )
            ) : (
              <p className="mb-3 rounded-md border border-amber-400/25 bg-amber-950/15 p-2.5 text-[11px] leading-5 text-amber-100">
                Not verified: this report was worked out in the author&apos;s browser and has not been checked by CorraTrade. Treat its numbers as the author&apos;s claim.
              </p>
            )}
            <ReportView report={shown.report} curve={shown.report.curve ?? []} />
          </>
        )}
      </Section>

      <Section title="Live trades">
        <div className="overflow-x-auto">
          <table className="w-full min-w-120 text-left text-[12px]">
            <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 font-medium">Opened</th><th className="py-1 font-medium">Where</th><th className="py-1 font-medium">Market</th><th className="py-1 font-medium">Side</th><th className="py-1 font-medium">Outcome</th><th className="py-1 text-right font-medium">R</th></tr></thead>
            <tbody className="divide-y divide-zinc-900">
              {data.trades.length === 0 && <tr><td colSpan={6} className="py-3 text-zinc-500">No live trades.</td></tr>}
              {data.trades.map((trade, index) => (
                <tr key={index}>
                  <td className="py-1.5 text-zinc-400">{dateTime(trade.opened)}</td>
                  <td><Pill tone={trade.source === "broker" ? "brand" : "zinc"}>{trade.source}</Pill></td>
                  <td>{trade.symbol}</td><td>{trade.direction}</td><td>{trade.exit_reason ?? trade.status}</td>
                  <td className="text-right font-mono tabular-nums">{trade.pnl !== null && trade.risk ? rValue(trade.pnl / trade.risk) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

/** The plain-English summary of a version, or null if its rules no longer validate. */
function summaryOf(definition: unknown): string[] | null {
  const checked = validateStrategy(definition, { crossMarket: true });
  return checked.valid ? describeStrategy(checked.definition) : null;
}

/** Every saved version of the rules, newest first, with what changed from the one before it. */
function VersionHistory({ versions }: { versions: Detail["versions"] }) {
  if (versions.length === 0) return null;
  const summaries = versions.map((version) => summaryOf(version.definition));
  return (
    <Section title={`Versions (${versions.length})`}>
      <ol className="space-y-3">
        {versions.map((version, index) => {
          const now = summaries[index];
          const before = summaries[index + 1];
          const added = now && before ? now.filter((line) => !before.includes(line)) : [];
          const removed = now && before ? before.filter((line) => !now.includes(line)) : [];
          return (
            <li key={version.id} className="text-[12px]">
              <p className="text-zinc-300">{dateTime(version.created_at)}{version.current && <span className="ml-2"><Pill tone="brand">current</Pill></span>}</p>
              {index === versions.length - 1 ? (
                <p className="text-[11px] text-zinc-500">First saved version.</p>
              ) : !now || !before ? (
                <p className="text-[11px] text-zinc-500">These rules can no longer be read, so the change cannot be shown.</p>
              ) : added.length === 0 && removed.length === 0 ? (
                <p className="text-[11px] text-zinc-500">Only details that do not change the summary (for example the name or a description).</p>
              ) : (
                <ul className="mt-1 space-y-0.5 font-mono text-[11px]">
                  {removed.map((line) => <li key={`-${line}`} className="text-rose-300">− {line}</li>)}
                  {added.map((line) => <li key={`+${line}`} className="text-emerald-300">+ {line}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
