import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { openSharedReport } from "@trademind/api/lib/shared-reports";
import { PublicShell } from "@/components/marketing/landing/shell";
import { formatR } from "@/lib/tester/format";

export const dynamic = "force-dynamic";
// A private link: it is not for search engines.
export const metadata: Metadata = { title: "Verified test report", robots: { index: false, follow: false } };

function Curve({ points }: { points: Array<{ total: number }> }) {
  if (points.length < 2) return null;
  const values = points.map((point) => point.total);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (index: number) => (index / (points.length - 1)) * 600;
  const y = (value: number) => 150 - ((value - min) / span) * 140 - 5;
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.total).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 600 150" role="img" aria-label="Running total of R across the test's trades" className="mt-3 w-full">
      <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="4 4" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const report = await openSharedReport(token);
  if (!report) notFound();
  const { summary, checks, curve, costsNote } = report.snapshot;
  const stat = (label: string, value: string) => (
    <div className="rounded-lg border border-white/10 p-4">
      <p className="text-xs opacity-60">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
  return (
    <PublicShell signupOpen={process.env.PUBLIC_SIGNUP_ENABLED === "true"}>
      <article className="mx-auto max-w-3xl px-5 py-16">
        <p className="text-xs uppercase tracking-wide opacity-60">Verified test report</p>
        <h1 className="mt-2 text-3xl font-semibold">{report.strategyName}</h1>
        <p className="mt-2 text-sm opacity-70">
          {report.pairs.join(", ")} · last {report.testDays} days · checked by CorraTrade on {summary.testedAt.slice(0, 10)}
        </p>
        <p className="mt-4 rounded-md border border-white/10 p-3 text-sm opacity-80">
          The person who shared this ran the test; CorraTrade then ran it again on its own servers, and every number below comes from that second run, not from the sharer. The strategy&apos;s rules are not shown. Past results are not a prediction.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stat("Trades", summary.trades === null ? "n/a" : String(summary.trades))}
          {stat("Average per trade", formatR(summary.avgR))}
          {stat("Win rate", summary.winRatePct === null ? "n/a" : `${summary.winRatePct.toFixed(0)}%`)}
          {stat("Profit factor", summary.profitFactor === null ? "n/a" : summary.profitFactor.toFixed(2))}
        </div>
        {summary.ciLowR !== null && summary.ciHighR !== null && (
          <p className="mt-3 text-sm opacity-70">
            The 95% range for the average is {formatR(summary.ciLowR)} to {formatR(summary.ciHighR)}. A range that includes zero means the edge may be luck.
          </p>
        )}
        <Curve points={curve} />
        <h2 className="mt-8 text-lg font-semibold">Go-live checks</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {checks.map((check) => (
            <li key={check.label} className="flex justify-between gap-4 rounded-md border border-white/10 px-3 py-2">
              <span>{check.passed ? "Passed" : "Failed"}: {check.label}</span>
              <span className="opacity-60">{check.actual}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs opacity-60">{costsNote} This is a test on past prices, not advice and not a promise of future results. Trading forex and CFDs carries a high risk of losing money.</p>
      </article>
    </PublicShell>
  );
}
