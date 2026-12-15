"use client";

import { useEffect, useState } from "react";
import { Download, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { dateTime } from "@/lib/client/format";
import { Button } from "../ui/button";

type Summary = {
  entries: number;
  head: string | null;
  sealedSince: string | null;
  lastSealed: string | null;
  check: { ok: true; head: string; count: number } | { ok: false; brokenAt: number; reason: string };
};

type Gap = { trades: number; testAvgR: number | null; forwardAvgR: number | null; gapR: number | null; low: number | null; high: number | null; verdict: "untested" | "too_few" | "below" | "above" | "consistent"; note: string };
const r = (value: number | null) => (value === null ? "–" : `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`);

/**
 * The sealed record of what this strategy did: each entry is hashed together with the one before it, so an
 * old entry cannot be changed or removed without breaking the rest. Read-only; the download can be checked elsewhere.
 */
export function TrackRecordCard({ deploymentId }: { deploymentId: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [gap, setGap] = useState<Gap | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/deployments/${deploymentId}/record`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("failed");
        const body = (await response.json()) as { summary: Summary; gap: Gap | null };
        if (live) {
          setSummary(body.summary);
          setGap(body.gap);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [deploymentId]);

  if (failed) return null;
  if (!summary) return <div className="mt-3 h-16 animate-pulse rounded-lg bg-zinc-900/60" aria-label="Loading the track record" />;

  const ok = summary.check.ok;
  return (
    <section className="mt-3 rounded-lg border border-zinc-800 p-3 text-[11px] leading-5 text-zinc-300" aria-label="Sealed track record">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium text-zinc-100">
          {ok ? <ShieldCheck className="size-3.5 text-emerald-300" aria-hidden /> : <TriangleAlert className="size-3.5 text-rose-300" aria-hidden />}
          Sealed track record
        </p>
        <Button size="sm" variant="outline" onClick={() => window.location.assign(`/api/deployments/${deploymentId}/record?download=1`)}>
          <Download className="size-3" aria-hidden /> Download to check
        </Button>
      </div>
      {ok ? (
        <p className="mt-1 text-zinc-400">
          {summary.entries} {summary.entries === 1 ? "entry" : "entries"} sealed since {summary.sealedSince ? dateTime(summary.sealedSince) : "now"}: the rules it started with, every signal (including the ones it skipped), every trade and every pause. Each entry is linked to the one before it, so a change to history would show.
        </p>
      ) : (
        <p role="alert" className="mt-1 text-rose-200">
          This record does not check out: {summary.check.reason} Do not rely on it, and tell support.
        </p>
      )}
      {summary.head && (
        <p className="mt-1 break-all font-mono text-[10px] text-zinc-500" title="Keep a copy of this: if it ever changes for the same entries, the history was altered.">
          Latest hash {summary.head}{" "}
          <button type="button" className="text-brand-300 underline" onClick={() => void navigator.clipboard?.writeText(summary.head ?? "").then(() => toast.success("Hash copied."))}>
            copy
          </button>
        </p>
      )}
      {gap && (
        <div className="mt-2 rounded-md border border-zinc-800 bg-zinc-900/40 p-2" aria-label="Test against sealed results">
          <p className="font-medium text-zinc-200">Test against sealed results</p>
          <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
            <span>Test average per trade <span className="font-mono text-zinc-100">{r(gap.testAvgR)}</span></span>
            <span>Sealed trades ({gap.trades}) <span className="font-mono text-zinc-100">{r(gap.forwardAvgR)}</span></span>
            {gap.gapR !== null && gap.low !== null && gap.high !== null && (
              <span>Gap <span className={`font-mono ${gap.gapR < 0 ? "text-amber-200" : "text-zinc-100"}`}>{r(gap.gapR)}</span> (sealed range {r(gap.low)} to {r(gap.high)})</span>
            )}
          </div>
          <p className="mt-1 text-zinc-400">{gap.note}</p>
        </div>
      )}
      <p className="mt-1 text-[10px] text-zinc-500">Entries are sealed within about 15 minutes of the event. Past results only, not a prediction.</p>
    </section>
  );
}
