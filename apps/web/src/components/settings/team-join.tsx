"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "../ui/button";
import { PanelTitle } from "../pages/shared";

/** Where an invite link lands: says what joining means, and joins on a click. */
export function TeamJoin() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [info, setInfo] = useState<{ ownerEmail: string; inviteEmail: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/team/join?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { ownerEmail?: string; inviteEmail?: string; error?: string };
        if (cancelled) return;
        if (response.ok && body.ownerEmail && body.inviteEmail) setInfo({ ownerEmail: body.ownerEmail, inviteEmail: body.inviteEmail });
        else setError(body.error ?? "This invite link is not valid. Ask for a new one.");
      })
      .catch(() => !cancelled && setError("Could not reach the server. Try again."));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/team/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "The invite could not be accepted.");
      router.push("/settings");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The invite could not be accepted.");
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-stack">
      <section className="panel max-w-xl">
        <PanelTitle title="Join a team" subtitle={info ? "You were invited to share a CorraTrade plan." : "Team invite"} />
        {error && <p className="micro-disclaimer red" role="alert">{error}</p>}
        {info && (
          <>
            <p className="text-[12px] leading-5 text-zinc-300">
              <strong>{info.ownerEmail}</strong> invited {info.inviteEmail} to their team.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] leading-5 text-zinc-400">
              <li>You get the team&apos;s plan features while you are a member.</li>
              <li>You keep your own strategies and broker accounts.</li>
              <li>{info.ownerEmail} can see which strategies you run, and your orders and activity from the day you join, read only.</li>
              <li>They cannot trade for you, change your strategies, or see your broker passwords or balances.</li>
              <li>You or they can end this at any time. If it ends, features that need the plan stop.</li>
            </ul>
            <Button className="mt-4" disabled={busy} onClick={() => void accept()}>{busy ? "Joining…" : "Join the team"}</Button>
          </>
        )}
      </section>
    </div>
  );
}
