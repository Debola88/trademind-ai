"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PanelTitle } from "../pages/shared";

/** Settings panel for deactivating your own account. Nothing is deleted, and it can be undone. */
export function DeactivateSection() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/account/deactivate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: form.get("password") }),
      });
      const result: { error?: string } = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? `Could not deactivate the account (HTTP ${response.status}).`);
        return;
      }
      // The session is gone; go to the sign-in page.
      window.location.assign("/login");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <PanelTitle
        title="Deactivate account"
        subtitle="Switch your account off without losing anything. You can bring it back whenever you like."
      />
      <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-slate-400">
        <li>You are signed out everywhere and can no longer sign in.</li>
        <li>Your saved strategies and test history are kept.</li>
        <li>To reactivate, try to sign in and ask for the email link, or use the link in an email we send you.</li>
      </ul>
      {!open ? (
        <div className="mt-4">
          <Button variant="outline" onClick={() => setOpen(true)}>
            Deactivate my account
          </Button>
        </div>
      ) : (
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
          <label className="text-xs text-slate-400">
            Confirm with your password
            <Input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              maxLength={256}
              className="mt-1 w-64"
              aria-invalid={error !== ""}
            />
          </label>
          <Button type="submit" variant="destructive" disabled={busy}>
            {busy ? "Deactivating…" : "Deactivate"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setError("");
            }}
          >
            Keep my account
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="micro-disclaimer red">
          {error}
        </p>
      )}
    </section>
  );
}
