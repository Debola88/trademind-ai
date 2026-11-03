"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { tokenFromSearch } from "@/lib/auth/password-form";
import { AuthCard, EmailField, Notice, postJson, SubmitButton } from "./auth-card";

type Status = "idle" | "busy" | "done" | "failed";

/**
 * Reactivating needs a click on purpose: mail programs and security scanners
 * often open links automatically, and a link that reactivated on load would be
 * used up before the person ever saw it.
 */
export default function ReactivatePanel() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestMessage, setRequestMessage] = useState("");

  useEffect(() => {
    setToken(tokenFromSearch(window.location.search));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function reactivate() {
    setStatus("busy");
    setError("");
    try {
      await postJson("/api/auth/reactivate", { token });
      setStatus("done");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reactivate your account. Please try again.");
      setStatus("failed");
    }
  }

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequestBusy(true);
    setRequestMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await postJson<{ message?: string }>("/api/auth/request-reactivation", { email: form.get("email") });
      setRequestMessage(result.message ?? "If that address belongs to a deactivated account, an email is on its way.");
    } catch (cause) {
      setRequestMessage(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setRequestBusy(false);
    }
  }

  if (status === "done") {
    return (
      <AuthCard title="Account reactivated" footer={<Link href="/login" className="text-cyan-300 hover:underline">Sign in</Link>}>
        <Notice kind="success">Welcome back. Your account is active again, with your strategies and history as you left them.</Notice>
      </AuthCard>
    );
  }

  const showRequest = token === null || status === "failed";
  return (
    <AuthCard
      title="Reactivate your account"
      subtitle={token === null ? undefined : "Press the button to switch your account back on."}
      footer={<Link href="/login" className="text-cyan-300 hover:underline">Back to sign in</Link>}
    >
      <div className="space-y-5">
        {token === null && <Notice kind="error">This reactivation link is missing or incomplete.</Notice>}
        {token && (
          <button
            type="button"
            onClick={() => void reactivate()}
            disabled={status === "busy"}
            className="flex h-12 w-full items-center justify-center rounded-lg bg-cyan-300 px-4 text-sm font-semibold text-slate-950 transition hover:brightness-105 disabled:cursor-wait disabled:opacity-60"
          >
            {status === "busy" ? "Reactivating…" : "Reactivate my account"}
          </button>
        )}
        {status === "failed" && <Notice kind="error">{error}</Notice>}
        {showRequest && (
          <form className="space-y-4 border-t border-white/8 pt-5" onSubmit={requestLink}>
            <p className="text-xs leading-5 text-slate-400">Need a new link? Enter the email address of the account.</p>
            <EmailField id="reactivate-email" />
            {requestMessage && <Notice kind="info">{requestMessage}</Notice>}
            <SubmitButton busy={requestBusy} busyText="Sending…">
              Email me a link
            </SubmitButton>
          </form>
        )}
      </div>
    </AuthCard>
  );
}
