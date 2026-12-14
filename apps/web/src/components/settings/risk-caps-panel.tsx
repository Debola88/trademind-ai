"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { PanelTitle } from "../pages/shared";

type Caps = { maxDailyLossPercent: number | null; maxOpenRiskPercent: number | null; cooldownLosses?: number | null; cooldownHours?: number | null };

/** Limits across every strategy on a broker account, on top of each strategy's own limits. */
export function RiskCapsPanel() {
  const [daily, setDaily] = useState("");
  const [open, setOpen] = useState("");
  const [streak, setStreak] = useState("");
  const [hours, setHours] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/execution/caps", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { caps: Caps } | null) => {
        if (!body) return;
        setDaily(body.caps.maxDailyLossPercent === null ? "" : String(body.caps.maxDailyLossPercent));
        setOpen(body.caps.maxOpenRiskPercent === null ? "" : String(body.caps.maxOpenRiskPercent));
        setStreak(body.caps.cooldownLosses == null ? "" : String(body.caps.cooldownLosses));
        setHours(body.caps.cooldownHours == null ? "" : String(body.caps.cooldownHours));
        setLoaded(true);
      })
      .catch(() => {});
  }, []);

  async function save() {
    const numberOrNull = (text: string) => (text.trim() === "" ? null : Number(text));
    const values = [daily, open, streak, hours].map(numberOrNull);
    if (values.some((value) => value !== null && !Number.isFinite(value))) {
      toast.error("Use numbers only in these boxes, or leave a box empty for no limit.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/execution/caps", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxDailyLossPercent: daily.trim() === "" ? null : Number(daily), maxOpenRiskPercent: open.trim() === "" ? null : Number(open), cooldownLosses: streak.trim() === "" ? null : Number(streak), cooldownHours: hours.trim() === "" ? null : Number(hours) }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Your limits could not be saved.");
      toast.success("Account limits saved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Your limits could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return null;
  const field = "h-9 w-28 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100";
  return (
    <section className="panel">
      <PanelTitle
        title="Limits across all your strategies"
        subtitle="Each strategy has its own limits. These apply to everything together on each broker account, as a percentage of its balance. New trades are skipped, with the reason shown, once a limit is reached. Leave a box empty for no limit."
      />
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-[12px] text-zinc-300">
          Daily loss limit (%)
          <input className={`${field} mt-1 block`} inputMode="decimal" value={daily} onChange={(event) => setDaily(event.target.value)} placeholder="none" />
          <span className="mt-1 block max-w-48 text-[11px] text-zinc-500">No new trades for the rest of the day once today&apos;s realized losses reach this.</span>
        </label>
        <label className="text-[12px] text-zinc-300">
          Total open risk (%)
          <input className={`${field} mt-1 block`} inputMode="decimal" value={open} onChange={(event) => setOpen(event.target.value)} placeholder="none" />
          <span className="mt-1 block max-w-48 text-[11px] text-zinc-500">The most that all open and waiting trades together may put at risk.</span>
        </label>
        <label className="text-[12px] text-zinc-300">
          Cool-down after losses in a row
          <input className={`${field} mt-1 block`} inputMode="numeric" value={streak} onChange={(event) => setStreak(event.target.value)} placeholder="none" />
          <span className="mt-1 block max-w-48 text-[11px] text-zinc-500">2 to 10 losing trades in a row, across all strategies on the account.</span>
        </label>
        <label className="text-[12px] text-zinc-300">
          Pause for (hours)
          <input className={`${field} mt-1 block`} inputMode="numeric" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="none" />
          <span className="mt-1 block max-w-48 text-[11px] text-zinc-500">No new trades for this long after the last loss (1 to 72). Set both boxes or neither.</span>
        </label>
        <Button size="sm" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save limits"}</Button>
      </div>
    </section>
  );
}
