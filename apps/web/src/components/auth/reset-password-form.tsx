"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { passwordFormProblem, tokenFromSearch } from "@/lib/auth/password-form";
import { AuthCard, Notice, PasswordField, postJson, SubmitButton } from "./auth-card";

export default function ResetPasswordForm() {
  // undefined until the address has been read in the browser.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    setToken(tokenFromSearch(window.location.search));
    // Keep the secret out of the address bar, history and any later referrer.
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const problem = passwordFormProblem(password, String(form.get("confirm") ?? ""));
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await postJson("/api/auth/reset-password", { token, password });
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset the password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthCard title="Password changed" footer={<Link href="/login" className="text-brand-300 hover:underline">Sign in</Link>}>
        <Notice kind="success">Your password has been changed and you have been signed out everywhere. Sign in with the new one.</Notice>
      </AuthCard>
    );
  }

  if (token === null) {
    return (
      <AuthCard
        title="This link is not valid"
        footer={<Link href="/forgot-password" className="text-brand-300 hover:underline">Request a new link</Link>}
      >
        <Notice kind="error">The reset link is missing or incomplete. Open the link from your email again, or request a new one.</Notice>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Choose a new password"
      subtitle="You will be signed out of every device after changing it."
      footer={<Link href="/login" className="text-brand-300 hover:underline">Back to sign in</Link>}
    >
      <form className="space-y-5" onSubmit={submit} noValidate>
        <PasswordField id="reset-password" name="password" label="New password" autoComplete="new-password" placeholder="At least 12 characters" />
        <PasswordField id="reset-confirm" name="confirm" label="Confirm new password" autoComplete="new-password" />
        {error && (
          <Notice kind="error">
            {error}{" "}
            {/expired|invalid/i.test(error) && (
              <Link href="/forgot-password" className="underline">
                Request a new link
              </Link>
            )}
          </Notice>
        )}
        <SubmitButton busy={busy || token === undefined} busyText={token === undefined ? "Loading…" : "Saving…"}>
          Change password
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
