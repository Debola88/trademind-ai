"use client";

import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import Link from "next/link";
import { apiCall } from "@/lib/client/http";
import { Button } from "../ui/button";

type Status = {
  needsReconsent: boolean;
  termsVersion: number;
  privacyVersion: number;
  changes: Array<{ effectiveDate: string; summary: string[] }>;
};

/**
 * Blocks the app until the signed-in user accepts the current Terms and
 * Privacy Policy, showing what changed. Nothing renders for users who are up to date.
 */
export function TermsGate() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiCall<Status>("/api/consent/terms").then(setStatus).catch(() => setStatus(null));
  }, []);

  if (!status?.needsReconsent) return null;

  async function accept() {
    if (!status) return;
    setBusy(true);
    setError("");
    try {
      setStatus(await apiCall<Status>("/api/consent/terms", { method: "POST", body: { termsVersion: status.termsVersion, privacyVersion: status.privacyVersion } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const first = status.changes.length === 0 || status.changes.every((change) => change.summary.length === 1 && change.summary[0].startsWith("The first"));

  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-90 bg-zinc-950/85 backdrop-blur-sm" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          className="fixed left-1/2 top-1/2 z-91 w-[calc(100vw-1.5rem)] max-w-120 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-zinc-700 bg-zinc-950 p-5 text-zinc-100 shadow-2xl focus:outline-none"
        >
          <DialogPrimitive.Title className="text-sm font-semibold">
            {first ? "Please accept our terms to continue" : "We have updated our terms"}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1 text-[11px] leading-5 text-zinc-400">
            {first
              ? "Your account was created before we recorded which version of the terms you agreed to."
              : "Here is what changed. Please review and accept to keep using your account."}
          </DialogPrimitive.Description>
          {!first && (
            <div className="mt-3 max-h-60 space-y-3 overflow-y-auto rounded-md border border-zinc-800 p-3">
              {status.changes.map((change) => (
                <div key={change.effectiveDate}>
                  <p className="text-[10px] text-zinc-500">Effective {change.effectiveDate}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-5 text-zinc-200">
                    {change.summary.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] text-zinc-400">
            Read the full{" "}
            <Link href="/terms" target="_blank" className="text-brand-300 hover:underline">Terms of Service</Link> and{" "}
            <Link href="/privacy" target="_blank" className="text-brand-300 hover:underline">Privacy Policy</Link>.
          </p>
          {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
          <div className="mt-4 flex items-center justify-between gap-2">
            <a href="/api/auth/logout" className="text-[11px] text-zinc-500 hover:text-zinc-300" onClick={async (event) => {
              event.preventDefault();
              await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
              window.location.assign("/login");
            }}>Sign out instead</a>
            <Button size="sm" disabled={busy} onClick={() => void accept()}>{busy ? "Saving…" : "I agree"}</Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
