"use client";

import { useState } from "react";
import { communityApi, type MessageView, type ReportReason } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

const REASONS: Array<[ReportReason, string]> = [
  ["spam", "Spam or unwanted promotion"],
  ["scam", "A scam or fraud"],
  ["financial_promotion", "Selling signals or managed accounts"],
  ["abuse", "Harassment or abuse"],
  ["other", "Something else"],
];

export type ReportTarget = { kind: "message"; message: MessageView } | { kind: "user"; username: string };

/** Reporting one message, or a trader as a whole (their behaviour, profile or direct messages). */
export function ReportDialog({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason>("spam");
  const [detail, setDetail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const who = target.kind === "message" ? target.message.author.username : target.username;

  function send() {
    setState("busy");
    setError("");
    const request = target.kind === "message"
      ? communityApi.messageAction(target.message.id, { action: "report", reason, detail: detail || undefined })
      : communityApi.reportPerson(target.username, { reason, detail: detail || undefined });
    void request.then(
      () => setState("done"),
      (cause) => {
        setError(cause instanceof Error ? cause.message : "The report could not be sent.");
        setState("idle");
      },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-100">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{target.kind === "message" ? `Report a message from @${who}` : `Report @${who}`}</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Reports go to the CorraTrade moderators, not to @{who}. You can also block them from their profile.
          </DialogDescription>
        </DialogHeader>
        {state === "done" ? (
          <p className="mt-3 text-[12px] text-zinc-300">Thank you. A moderator will review it.</p>
        ) : (
          <div className="mt-3 space-y-2 text-[12px]">
            {REASONS.map(([id, label]) => (
              <label key={id} className="flex items-center gap-2 text-zinc-300">
                <input type="radio" name="report-reason" checked={reason === id} onChange={() => setReason(id)} className="accent-brand-300" /> {label}
              </label>
            ))}
            <textarea
              value={detail}
              onChange={(event) => setDetail(event.target.value.slice(0, 500))}
              placeholder={target.kind === "user" ? "What happened? (optional, but it helps the moderators)" : "Anything a moderator should know (optional)"}
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[12px] text-zinc-100"
              rows={target.kind === "user" ? 3 : 2}
            />
            {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
          </div>
        )}
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose}>{state === "done" ? "Close" : "Cancel"}</Button>
          {state !== "done" && <Button size="sm" disabled={state === "busy"} onClick={send}>Send report</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
