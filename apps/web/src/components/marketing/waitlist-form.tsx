"use client";

import { useState, type FormEvent } from "react";
import { postJson } from "../auth/auth-card";
import { BotCheck, botCheckOn } from "../auth/bot-check";

/** Asks for an email address while registration is closed, so visitors have a way in. */
export function WaitlistForm({ className = "" }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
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
      const result = await postJson<{ message?: string }>("/api/waitlist", { email: form.get("email"), botToken });
      setDone(result.message ?? "You are on the list. We will email you when registration opens.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      setBotReset((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p role="status" className={`text-[14px] text-[var(--lime)] ${className}`}>{done}</p>;
  return (
    <form onSubmit={submit} className={`mx-auto flex max-w-md flex-col gap-3 ${className}`} aria-label="Join the waitlist">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="waitlist-email" className="sr-only">Email address</label>
        <input
          id="waitlist-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          className="h-12 flex-1 rounded-full border border-[var(--line-strong)] bg-transparent px-5 text-[14px] outline-none focus:border-[var(--lime)]"
        />
        <button
          type="submit"
          disabled={busy}
          className="h-12 rounded-full bg-[var(--lime)] px-6 text-[14px] font-semibold text-[#0b0d07] disabled:opacity-60"
        >
          {busy ? "Adding…" : "Join the waitlist"}
        </button>
      </div>
      <BotCheck onToken={setBotToken} resetKey={botReset} />
      {error ? <p role="alert" className="text-[13px] text-red-300">{error}</p> : null}
    </form>
  );
}
