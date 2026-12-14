"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";

/**
 * Makes a public link to a finished test. CorraTrade runs the test again on its
 * own servers and publishes only its own numbers, never the rules, so the page
 * can be trusted by whoever is shown it.
 */
export function ShareReportButton({ runId }: { runId: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  async function share() {
    setBusy(true);
    try {
      const response = await fetch("/api/tester/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      const body = (await response.json().catch(() => ({}))) as { share?: { path: string }; error?: string };
      if (!response.ok || !body.share) throw new Error(body.error ?? "The report could not be shared.");
      const url = `${window.location.origin}${body.share.path}`;
      setLink(url);
      await navigator.clipboard?.writeText(url).catch(() => {});
      toast.success("Link copied. Anyone with it can see the checked results, not your rules.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "The report could not be shared.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => void share()}
        disabled={busy}
        title="CorraTrade checks the test again on its own servers and shows only those results"
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zinc-700 px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
      >
        <Link2 size={13} aria-hidden /> {busy ? "Checking the test…" : "Share verified report"}
      </button>
      {link && <input readOnly value={link} aria-label="Public link" onFocus={(event) => event.currentTarget.select()} className="h-8 w-56 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-[11px] text-zinc-300" />}
    </span>
  );
}
