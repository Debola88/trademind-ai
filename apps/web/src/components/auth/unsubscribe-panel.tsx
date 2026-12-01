"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthCard, Notice, SubmitButton } from "./auth-card";

/**
 * The page behind every email's "Unsubscribe" link. A button, rather than
 * unsubscribing on load, so mail scanners that open links cannot unsubscribe
 * people by accident. Mail apps' own one-click button posts directly instead.
 */
export default function UnsubscribePanel() {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token"));
  }, []);

  async function unsubscribe() {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch("/api/email/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      setResult(response.ok ? { kind: "success", message: body.message ?? "You are unsubscribed." } : { kind: "error", message: body.error ?? "That did not work." });
    } catch {
      setResult({ kind: "error", message: "Could not reach the server. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Unsubscribe"
      subtitle="Stop these emails. Account and security emails will still reach you."
      footer={<Link href="/settings#notifications" className="text-brand-300 hover:underline">Choose exactly which emails you get</Link>}
    >
      {result ? (
        <Notice kind={result.kind}>{result.message}</Notice>
      ) : token === null ? null : token ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void unsubscribe();
          }}
        >
          <SubmitButton busy={busy} busyText="Unsubscribing…">Unsubscribe</SubmitButton>
        </form>
      ) : (
        <Notice kind="error">This link is incomplete. Use the link from the email, or manage emails in Settings.</Notice>
      )}
    </AuthCard>
  );
}
