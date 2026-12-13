"use client";

import { useEffect, useState } from "react";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { ago, dateTime, num, Pill, Section } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type System = {
  jobs: Array<{ job: string; runs: number; failed: number; last_started: string; last_status: string; avg_seconds: number | null }>;
  recentFailures: Array<{ id: string; job: string; error: string | null; started_at: string }>;
  freshness: Array<{ symbol: string; timeframe: string; latest: string | null; syncedAt: string | null; stored: number; ageHours: number | null }>;
  email: Array<{ status: string; count: number }>;
  suppressions: Array<{ reason: string; count: number }>;
  ai: Array<{ model: string | null; requests: number; invalid: number; avg_repairs: number | null }>;
  security: { lockedOutNow: number; busyNetworks: Array<{ network: string; accounts: number }>; staffWithoutTwoFactor: string[]; trialRefused30?: number; sharedDevices?: number };
  switches: Array<{ name: string; on: boolean }>;
  migrations: { applied: number; latest: string | null };
};

/** How stale a timeframe's newest candle may be before it is flagged (weekends allowed for). */
const STALE_HOURS: Record<string, number> = { "15min": 1, "1h": 3, "4h": 9, "1day": 80 };

export function SystemPage() {
  const call = useAdminApi();
  const [data, setData] = useState<System | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  useEffect(() => {
    call<System>("/api/admin/system").then(setData, (cause) => setError(cause instanceof Error ? cause.message : "System health could not be loaded."));
  }, [call]);

  return (
    <div className="space-y-4">
      <AdminHeading title="System" description="Background jobs, market data, email, AI usage, the switches in force and security signals. Market data looks behind over the weekend; that is normal." />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-zinc-900/50" />}
      {data && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Background jobs (7 days)">
              <table className="w-full text-[12px]">
                <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 text-left font-medium">Job</th><th className="py-1 text-right font-medium">Runs</th><th className="py-1 text-right font-medium">Failed</th><th className="py-1 text-right font-medium">Avg s</th><th className="py-1 text-right font-medium">Last</th></tr></thead>
                <tbody className="divide-y divide-zinc-900">
                  {data.jobs.length === 0 && <tr><td colSpan={5} className="py-3 text-zinc-500">No job runs recorded.</td></tr>}
                  {data.jobs.map((row) => (
                    <tr key={row.job}><td className="py-1.5 text-zinc-200">{row.job}</td><td className="text-right font-mono">{row.runs}</td><td className={`text-right font-mono ${row.failed ? "text-rose-300" : ""}`}>{row.failed}</td><td className="text-right font-mono">{num(row.avg_seconds, 1)}</td><td className="text-right"><Pill tone={row.last_status === "failed" ? "red" : row.last_status === "succeeded" ? "green" : "zinc"}>{row.last_status}</Pill> <span className="text-[11px] text-zinc-500">{ago(row.last_started)}</span></td></tr>
                  ))}
                </tbody>
              </table>
              {data.recentFailures.length > 0 && (
                <>
                  <h3 className="mt-4 text-[11px] font-medium text-zinc-400">Latest failures</h3>
                  <ul className="mt-1 space-y-1 text-[11px]">{data.recentFailures.map((row) => <li key={row.id}><span className="text-zinc-200">{row.job}</span> <span className="text-zinc-500">{dateTime(row.started_at)}</span><span className="block text-rose-200">{row.error?.slice(0, 200)}</span></li>)}</ul>
                </>
              )}
            </Section>
            <Section title="Market data">
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-[12px]">
                  <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 text-left font-medium">Market</th><th className="py-1 text-left font-medium">Timeframe</th><th className="py-1 text-right font-medium">Newest candle</th><th className="py-1 text-right font-medium">Stored</th></tr></thead>
                  <tbody className="divide-y divide-zinc-900">
                    {data.freshness.map((row) => {
                      const stale = row.ageHours === null || row.ageHours > (STALE_HOURS[row.timeframe] ?? 24);
                      return <tr key={`${row.symbol}-${row.timeframe}`}><td className="py-1.5 text-zinc-200">{row.symbol}</td><td>{row.timeframe}</td><td className={`text-right ${stale ? "text-amber-300" : "text-zinc-300"}`}>{ago(row.latest)}</td><td className="text-right font-mono">{row.stored.toLocaleString("en-GB")}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Email (7 days)">
              <ul className="flex flex-wrap gap-1.5 text-[12px]">{data.email.length === 0 ? <li className="text-zinc-500">No email.</li> : data.email.map((row) => <li key={row.status}><Pill tone={row.status === "failed" ? "red" : row.status === "sent" ? "green" : "zinc"}>{row.status}: {row.count}</Pill></li>)}</ul>
              <h3 className="mt-3 text-[11px] font-medium text-zinc-400">Addresses we no longer email</h3>
              <ul className="mt-1 text-[12px] text-zinc-300">{data.suppressions.length === 0 ? <li className="text-zinc-500">None.</li> : data.suppressions.map((row) => <li key={row.reason}>{row.reason}: {row.count}</li>)}</ul>
            </Section>
            <Section title="AI: strategies from words (30 days)">
              <ul className="space-y-1 text-[12px]">
                {data.ai.length === 0 && <li className="text-zinc-500">No requests.</li>}
                {data.ai.map((row) => <li key={row.model ?? "unknown"}><span className="text-zinc-200">{row.model ?? "unknown model"}</span>: {row.requests} requests · {row.invalid} unusable ({row.requests ? Math.round((row.invalid / row.requests) * 100) : 0}%) · {num(row.avg_repairs, 1)} repair rounds on average</li>)}
              </ul>
              <p className="mt-2 text-[10px] text-zinc-500">Token counts are not recorded, so cost is not shown; check the provider&apos;s dashboard for spend.</p>
            </Section>
            <Section title="Security">
              <ul className="space-y-1.5 text-[12px]">
                <li>{data.security.lockedOutNow} sign-in fingerprint{data.security.lockedOutNow === 1 ? "" : "s"} locked out right now (too many attempts)</li>
                <li>{data.security.staffWithoutTwoFactor.length === 0 ? "All staff have two-step sign-in." : <span className="text-amber-300">Without two-step sign-in (cannot open the console): {data.security.staffWithoutTwoFactor.join(", ")}</span>}</li>
                <li>{data.security.trialRefused30 ?? 0} new account{data.security.trialRefused30 === 1 ? " was" : "s were"} refused a trial in 30 days (their device already had one)</li>
                <li className={data.security.sharedDevices ? "text-amber-300" : undefined}>{data.security.sharedDevices ?? 0} device{data.security.sharedDevices === 1 ? " is" : "s are"} behind 3 or more accounts</li>
                <li>{data.security.busyNetworks.length === 0 ? "No network opened 3 or more accounts this week." : <span className="text-amber-300">Networks with 3+ sign-ups this week: {data.security.busyNetworks.map((row) => `${row.network}… (${row.accounts})`).join(", ")}</span>}</li>
              </ul>
            </Section>
          </div>
          <Section title="Switches in force">
            <ul className="flex flex-wrap gap-1.5 text-[11px]">{data.switches.map((row) => <li key={row.name}><Pill tone={row.on ? "green" : "zinc"}>{row.name} {row.on ? "on" : "off"}</Pill></li>)}</ul>
            <p className="mt-2 text-[11px] text-zinc-500">These are set in the hosting environment and change with a redeploy. Database: {data.migrations.applied} migrations applied, latest {data.migrations.latest ?? "unknown"}.</p>
          </Section>
        </>
      )}
    </div>
  );
}
