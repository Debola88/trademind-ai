"use client";

import { useCallback, useEffect, useState } from "react";
import { OctagonX } from "lucide-react";
import { brokersApi } from "@/lib/client/brokers-api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";

/**
 * The kill switch in the top bar. Shown once a broker is connected. Stops all
 * broker strategies and pending orders; optionally closes every open position.
 */
const OPEN_EVENT = "corratrade:open-kill-switch";

/** Opens the kill switch's confirmation from anywhere (the command palette uses it). */
export function openKillSwitch() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function KillSwitch() {
  const [state, setState] = useState<{ connected: boolean; halted: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [closePositions, setClosePositions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");

  const load = useCallback(async () => {
    try {
      const overview = await brokersApi.overview();
      setState({ connected: overview.connections.length > 0, halted: overview.halted });
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  if (!state || (!state.connected && !state.halted)) return null;

  async function halt() {
    setBusy(true);
    setResult("");
    try {
      const outcome = await brokersApi.halt(closePositions);
      setResult(
        `Trading stopped. ${outcome.cancelled} pending order(s) cancelled${closePositions ? `, ${outcome.closed} position(s) closed` : ""}.` +
          (outcome.closeFailures.length ? ` Could not close: ${outcome.closeFailures.join("; ")}. Close these at your broker.` : ""),
      );
      setState((current) => (current ? { ...current, halted: true } : current));
    } catch (cause) {
      setResult(cause instanceof Error ? cause.message : "The kill switch failed. Close positions at your broker directly.");
    } finally {
      setBusy(false);
    }
  }

  async function resume() {
    setBusy(true);
    try {
      await brokersApi.resume();
      setState((current) => (current ? { ...current, halted: false } : current));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(true); setConfirm(""); setResult(""); }}
        className={state.halted
          ? "inline-flex h-9 items-center gap-1.5 rounded-md border border-amber-400/40 bg-amber-950/30 px-2.5 text-[11px] font-medium text-amber-100"
          : "inline-flex h-9 items-center gap-1.5 rounded-md border border-rose-400/40 px-2.5 text-[11px] font-medium text-rose-200 hover:bg-rose-950/30"}
        aria-label={state.halted ? "Trading is stopped. Resume trading" : "Stop all trading"}
      >
        <OctagonX size={14} aria-hidden="true" />
        <span>{state.halted ? "Stopped" : "Stop"}<span className="hidden sm:inline"> trading</span></span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-110">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{state.halted ? "Trading is stopped" : "Stop all trading"}</DialogTitle>
            <DialogDescription className="text-[11px] leading-5 text-zinc-400">
              {state.halted
                ? "No order will be placed for you until you resume. Strategies stay paused; resume each one from My strategies."
                : "Pauses every strategy that trades through a broker and cancels orders waiting to be placed."}
            </DialogDescription>
          </DialogHeader>
          {result ? (
            <p className="mt-3 text-[11px] leading-5 text-zinc-200" role="status">{result}</p>
          ) : !state.halted && (
            <div className="mt-3 space-y-3">
              <label className="flex items-start gap-2 text-[11px] text-zinc-300">
                <input type="checkbox" checked={closePositions} onChange={(event) => setClosePositions(event.target.checked)} className="mt-0.5 accent-rose-300" />
                Also close every open position the strategies opened, at the market price
              </label>
              <label className="block text-[11px] text-zinc-400">
                Type <strong className="font-mono text-zinc-200">STOP</strong> to confirm
                <Input value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="off" className="mt-1 h-8 font-mono text-xs" />
              </label>
            </div>
          )}
          <DialogFooter className="mt-4">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>{result ? "Done" : "Cancel"}</Button>
            {state.halted ? (
              <Button size="sm" disabled={busy} onClick={() => void resume()}>{busy ? "Resuming…" : "Allow trading again"}</Button>
            ) : !result && (
              <Button variant="destructive" size="sm" disabled={busy || confirm !== "STOP"} onClick={() => void halt()}>{busy ? "Stopping…" : "Stop trading"}</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
