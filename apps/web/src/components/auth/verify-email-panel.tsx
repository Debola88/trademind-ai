"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { tokenFromSearch } from "@/lib/auth/password-form";
import { cn } from "@/components/ui/button";
import { AuthCard, EmailField, Notice, postJson, SubmitButton } from "./auth-card";
import { sheen } from "./auth-shell";

type Status = "idle" | "busy" | "done" | "failed";

/**
 * Confirming needs a click on purpose: mail programs and security scanners
 * often open links automatically, and a link that confirms on load would be
 * used up before the person ever saw it.
 */
export default function VerifyEmailPanel() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  useEffect(() => {
    const found = tokenFromSearch(window.location.search);
    // Keep a token already read: this can run twice (React runs effects twice in
    // development), and the second run finds the address already cleaned below.
    setToken((current) => current ?? found);
    if (found) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function confirm() {
    setStatus("busy");
    setError("");
    try {
      await postJson("/api/auth/verify-email", { token });
      setStatus("done");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm your email. Please try again.");
      setStatus("failed");
    }
  }

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResendBusy(true);
    setResendMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await postJson<{ message?: string }>("/api/auth/resend-verification", { email: form.get("email") });
      setResendMessage(result.message ?? "If that address needs confirming, a new email is on its way.");
    } catch (cause) {
      setResendMessage(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setResendBusy(false);
    }
  }

  if (status === "done") {
    return (
      <AuthCard title="Email confirmed" footer={<Link href="/login" className="text-brand-300 hover:underline">Sign in</Link>}>
        <Notice kind="success">Thank you. Your email address is confirmed and you can sign in.</Notice>
      </AuthCard>
    );
  }

  const showResend = token === null || status === "failed";
  return (
    <AuthCard
      title="Confirm your email"
      subtitle={token === null ? undefined : "Press the button to finish creating your account."}
      footer={<Link href="/login" className="text-brand-300 hover:underline">Back to sign in</Link>}
    >
      <div className="space-y-5">
        {token === null && <Notice kind="error">This confirmation link is missing or incomplete.</Notice>}
        {token && (
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={status === "busy"}
            className={cn(sheen, "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-300 px-4 text-[15px] font-semibold text-zinc-950 shadow-[0_10px_40px_-12px_rgba(212,249,74,0.6)] transition duration-300 hover:-translate-y-px hover:bg-brand-200 active:translate-y-0 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07080b]")}
          >
            {status === "busy" ? "Confirming…" : "Confirm my email"}
          </button>
        )}
        {status === "failed" && <Notice kind="error">{error}</Notice>}
        {showResend && (
          <form className="space-y-4 border-t border-white/8 pt-5" onSubmit={resend}>
            <p className="text-xs leading-5 text-zinc-400">Need a new confirmation email? Enter your address.</p>
            <EmailField id="resend-email" />
            {resendMessage && <Notice kind="info">{resendMessage}</Notice>}
            <SubmitButton busy={resendBusy} busyText="Sending…">
              Send a new email
            </SubmitButton>
          </form>
        )}
      </div>
    </AuthCard>
  );
}
