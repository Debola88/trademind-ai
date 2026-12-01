"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, EmailField, Notice, postJson, SubmitButton } from "./auth-card";
import { BotCheck, botCheckOn } from "./bot-check";

export default function ForgotPasswordForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");
  const [botToken, setBotToken] = useState<string | null>(null);
  const [botReset, setBotReset] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (botCheckOn && !botToken) {
      setError("Complete the check that you are human first.");
      return;
    }
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await postJson<{ message?: string }>("/api/auth/forgot-password", { email: form.get("email"), botToken });
      setSentMessage(result.message ?? "If that address has an account, a reset email is on its way.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBotReset((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter your email address and we will send you a link to choose a new password."
      footer={
        <Link href="/login" className="text-brand-300 hover:underline">
          Back to sign in
        </Link>
      }
    >
      {sentMessage ? (
        <>
          <Notice kind="success">{sentMessage}</Notice>
          <p className="mt-4 text-xs leading-5 text-zinc-400">The link works once and expires in 1 hour.</p>
        </>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          <EmailField id="forgot-email" />
          <BotCheck onToken={setBotToken} resetKey={botReset} />
          {error && <Notice kind="error">{error}</Notice>}
          <SubmitButton busy={busy} busyText="Sending…">
            Send reset link
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
