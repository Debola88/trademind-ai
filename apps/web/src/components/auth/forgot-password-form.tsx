"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, EmailField, Notice, postJson, SubmitButton } from "./auth-card";

export default function ForgotPasswordForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await postJson<{ message?: string }>("/api/auth/forgot-password", { email: form.get("email") });
      setSentMessage(result.message ?? "If that address has an account, a reset email is on its way.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter your email address and we will send you a link to choose a new password."
      footer={
        <Link href="/login" className="text-cyan-300 hover:underline">
          Back to sign in
        </Link>
      }
    >
      {sentMessage ? (
        <>
          <Notice kind="success">{sentMessage}</Notice>
          <p className="mt-4 text-xs leading-5 text-slate-400">The link works once and expires in 1 hour.</p>
        </>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          <EmailField id="forgot-email" />
          {error && <Notice kind="error">{error}</Notice>}
          <SubmitButton busy={busy} busyText="Sending…">
            Send reset link
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
