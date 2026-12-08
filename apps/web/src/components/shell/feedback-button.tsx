"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { apiCall } from "@/lib/client/http";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

const KINDS = [
  ["problem", "Something is wrong"],
  ["question", "A question"],
  ["idea", "An idea"],
  ["other", "Something else"],
] as const;

/** "Help & feedback": a message straight to the CorraTrade team, with the page it was sent from. */
export function FeedbackButton() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("problem");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true);
    setError("");
    try {
      await apiCall("/api/feedback", { method: "POST", body: { kind, body, page: pathname } });
      setSent(true);
      setBody("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setSent(false); }} className="inline-flex items-center gap-1 hover:text-zinc-200">
        <LifeBuoy size={13} aria-hidden="true" /> Help &amp; feedback
      </button>
      <Dialog open={open} onOpenChange={(value) => !busy && setOpen(value)}>
        <DialogContent className="max-w-120">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Help &amp; feedback</DialogTitle>
            <DialogDescription className="text-[11px] leading-5 text-zinc-400">Goes straight to the team. We reply by email to the address you signed in with.</DialogDescription>
          </DialogHeader>
          {sent ? (
            <>
              <p className="mt-3 text-[13px] text-zinc-200">Thanks, we have it. If it needs an answer we will email you.</p>
              <DialogFooter className="mt-4"><Button size="sm" onClick={() => setOpen(false)}>Close</Button></DialogFooter>
            </>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="What is it about">
                {KINDS.map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value)} className={`rounded-full border px-2.5 py-1 text-[11px] ${kind === value ? "border-brand-300 text-brand-200" : "border-zinc-700 text-zinc-400 hover:border-zinc-500"}`}>
                    {label}
                  </button>
                ))}
              </div>
              <textarea value={body} onChange={(event) => setBody(event.target.value.slice(0, 4000))} rows={6} placeholder={kind === "problem" ? "What happened, and what did you expect?" : "Tell us…"} className="mt-3 w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[13px] text-zinc-100" aria-label="Your message" />
              {error && <p className="mt-1 text-[11px] text-rose-300" role="alert">{error}</p>}
              <DialogFooter className="mt-3">
                <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
                <Button size="sm" onClick={() => void send()} disabled={busy || !body.trim()}>{busy ? "Sending…" : "Send"}</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
