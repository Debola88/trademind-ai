"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { cn } from "@/components/ui/button";
import { postJson } from "./auth-card";
import { sheen } from "./auth-shell";

/**
 * The second step of sign-in, shown after a correct password when the account
 * has two-step sign-in on. Accepts the 6-digit app code or a backup code.
 */
export function TwoFactorStep({ onSignedIn, onRestart }: { onSignedIn: () => void; onRestart: (reason: "expired" | "cancelled") => void }) {
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await postJson("/api/auth/login/two-factor", { code });
      onSignedIn();
    } catch (cause) {
      const failure = cause as Error & { code?: string };
      if (failure.code === "CHALLENGE_EXPIRED") {
        onRestart("expired");
        return;
      }
      setError(failure.message || "Could not check the code. Try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={submit}>
      <div className="flex items-start gap-3 rounded-lg border border-white/6 bg-zinc-900/60 p-3.5 text-xs leading-5 text-zinc-300">
        <ShieldCheck size={17} className="mt-0.5 shrink-0 text-brand-300" aria-hidden="true" />
        <p>
          {useBackup
            ? "Enter one of the backup codes you saved when you turned on two-step sign-in. Each code works once."
            : "Open your authenticator app and enter the 6-digit code for this account."}
        </p>
      </div>

      <div>
        <label htmlFor="two-factor-code" className="mb-2 block text-[11px] font-medium text-zinc-300">
          {useBackup ? "Backup code" : "Authentication code"}
        </label>
        <input
          id="two-factor-code"
          name="code"
          autoFocus
          required
          value={code}
          onChange={(event) => setCode(useBackup ? event.target.value.toUpperCase() : event.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode={useBackup ? "text" : "numeric"}
          autoComplete="one-time-code"
          placeholder={useBackup ? "XXXX-XXXX" : "000000"}
          maxLength={useBackup ? 9 : 6}
          className="h-12 w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 text-center font-mono text-[18px] tracking-[0.4em] text-zinc-100 outline-none transition duration-300 placeholder:text-zinc-700 hover:border-white/[0.14] focus:border-brand-300/60 focus:bg-white/[0.04] focus:shadow-[0_0_0_4px_rgba(212,249,74,0.08),0_0_28px_-8px_rgba(212,249,74,0.35)]"
        />
      </div>

      {error && (
        <p className="rounded-lg border border-rose-400/20 bg-rose-400/[0.07] px-3 py-2.5 text-xs leading-5 text-rose-200" role="alert">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy || (useBackup ? code.replace(/-/g, "").length < 8 : code.length !== 6)}
        className={cn(sheen, "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-300 px-4 text-[15px] font-semibold text-zinc-950 shadow-[0_10px_40px_-12px_rgba(212,249,74,0.6)] transition duration-300 hover:-translate-y-px hover:bg-brand-200 active:translate-y-0 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07080b]")}
      >
        <span>{busy ? "Checking…" : "Verify and sign in"}</span>
        <ArrowRight size={18} aria-hidden="true" />
      </button>

      <div className="flex items-center justify-between text-xs">
        <button type="button" onClick={() => onRestart("cancelled")} className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-zinc-200">
          <ArrowLeft size={14} aria-hidden="true" /> Use a different account
        </button>
        <button
          type="button"
          onClick={() => {
            setUseBackup((value) => !value);
            setCode("");
            setError("");
          }}
          className="text-brand-300 hover:underline"
        >
          {useBackup ? "Use the app code instead" : "Use a backup code"}
        </button>
      </div>
    </form>
  );
}
