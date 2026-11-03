"use client";

import { BRAND_NAME } from "@trademind/shared/brand";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { passwordFormProblem } from "@/lib/auth/password-form";
import { AuthCard, EmailField, Notice, PasswordField, postJson, SubmitButton } from "./auth-card";

export default function SignupForm({ open }: { open: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const problem = passwordFormProblem(String(form.get("password") ?? ""), String(form.get("confirm") ?? ""), email);
    if (problem) {
      setError(problem);
      return;
    }
    if (form.get("terms") !== "on") {
      setError("Tick the box to accept the Terms of Service and Privacy Policy.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await postJson<{ message?: string }>("/api/auth/signup", {
        email,
        password: form.get("password"),
        acceptTerms: true,
      });
      setSentMessage(result.message ?? "Check your inbox for a confirmation email.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-up failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <AuthCard
        title="Sign-ups are not open yet"
        subtitle={`${BRAND_NAME} is currently invite-only. If you already have an account, sign in.`}
        footer={
          <Link href="/login" className="text-cyan-300 hover:underline">
            Go to sign in
          </Link>
        }
      >
        <Notice kind="info">We will open registration once the service is ready for everyone.</Notice>
      </AuthCard>
    );
  }

  if (sentMessage) {
    return (
      <AuthCard
        title="Check your email"
        footer={
          <Link href="/login" className="text-cyan-300 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <Notice kind="success">{sentMessage}</Notice>
        <p className="mt-4 text-xs leading-5 text-slate-400">
          The link works once and expires in 24 hours. You can sign in after you confirm your address.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Test trading strategies on historical data, with costs included."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="text-cyan-300 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-5" onSubmit={submit} noValidate>
        <EmailField id="signup-email" />
        <PasswordField id="signup-password" name="password" label="Password" autoComplete="new-password" placeholder="At least 12 characters" />
        <PasswordField id="signup-confirm" name="confirm" label="Confirm password" autoComplete="new-password" />
        <label className="flex items-start gap-3 text-xs leading-5 text-slate-300">
          <input type="checkbox" name="terms" required className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-300" />
          <span>
            I am 18 or over and agree to the{" "}
            <Link href="/terms" target="_blank" className="text-cyan-300 hover:underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" target="_blank" className="text-cyan-300 hover:underline">
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton busy={busy} busyText="Creating account…">
          Create account
        </SubmitButton>
        <p className="text-[11px] leading-5 text-slate-500">
          {BRAND_NAME} is an educational tool. Test results describe the past and are not predictions or financial advice.
        </p>
      </form>
    </AuthCard>
  );
}
