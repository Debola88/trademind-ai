"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { PanelTitle } from "../pages/shared";
import type { TeamMemberView } from "@trademind/api/lib/team/store";

type TeamState = { seats: number; members: TeamMemberView[]; membership: { ownerEmail: string; since: string } | null };

const date = (iso: string) => iso.slice(0, 10);
const r = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}R`;

/** Invite people to share the plan, see what they run, or leave the team you joined. */
export function TeamPanel() {
  const [state, setState] = useState<TeamState | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/team", { cache: "no-store" });
      if (response.ok) setState((await response.json()) as TeamState);
    } catch {
      /* the panel stays hidden */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function call(request: () => Promise<Response>, done: string) {
    setBusy(true);
    try {
      const response = await request();
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        toast.error(body.error ?? "That did not work. Try again.");
        return null;
      }
      toast.success(done);
      await load();
      return body;
    } catch {
      toast.error("Could not reach the server. Try again.");
      return null;
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  if (!state) return null;
  const { seats, members, membership } = state;
  if (seats <= 0 && members.length === 0 && !membership) return null;

  if (membership) {
    return (
      <section className="panel">
        <PanelTitle title="Your team" subtitle={`You are on ${membership.ownerEmail}'s team since ${date(membership.since)}.`} />
        <p className="text-[12px] leading-5 text-zinc-400">
          While you are a member you have the team&apos;s plan. {membership.ownerEmail} can see which strategies you run, and your orders and activity from the day you joined, and can remove you at any time. They cannot trade for you, change your strategies, or see your broker passwords or balances.
        </p>
        {confirming === "leave" ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-amber-100">
            <span>Leaving ends the shared plan. Strategies that need it will be paused. Leave?</span>
            <Button size="sm" disabled={busy} onClick={() => void call(() => fetch("/api/team/leave", { method: "POST" }), "You left the team.")}>Leave the team</Button>
            <Button size="sm" variant="outline" onClick={() => setConfirming(null)}>Stay</Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setConfirming("leave")}>Leave team</Button>
        )}
      </section>
    );
  }

  const used = members.length;
  return (
    <section className="panel">
      <PanelTitle title="Team" subtitle={`${used} of ${seats > 100 ? "unlimited" : seats} seats used. Members get your plan's features.`} />
      <p className="text-[12px] leading-5 text-zinc-400">
        Each member keeps their own strategies and broker accounts. You can see which strategies they run, and their orders and activity from the day they join, read only. You cannot trade for them, edit their strategies, or see their broker passwords or balances, and they are told this before they join.
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void call(() => fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }), "Invite created.").then((body) => {
            const made = body as { email: string; path: string } | null;
            if (made) {
              setLink({ email: made.email, url: `${window.location.origin}${made.path}` });
              setEmail("");
            }
          });
        }}
      >
        <Input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@example.com" aria-label="Email to invite" className="h-8 w-64 text-[12px]" />
        <Button size="sm" type="submit" disabled={busy || email.trim() === ""}>Invite</Button>
      </form>
      {link && (
        <div className="mt-3 rounded-md border border-zinc-800 p-3 text-[12px] leading-5 text-zinc-300">
          <p>Send this link to {link.email}. It only works for that address, and it is shown only now. Invites are not emailed automatically.</p>
          <input readOnly aria-label="Invite link" value={link.url} onFocus={(event) => event.currentTarget.select()} className="mt-2 w-full rounded-md border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200" />
          <Button size="sm" className="mt-2" onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast.success("Link copied."), () => toast.error("Could not copy. Select the link and copy it."))}>Copy link</Button>
        </div>
      )}
      {members.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-800/70 border-t border-zinc-800/70">
          {members.map((member) => (
            <li key={member.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 text-[12px]">
              <div className="min-w-0">
                <p className="truncate text-zinc-200">{member.email}</p>
                <p className="text-zinc-500">{member.status === "active" ? `Joined ${date(member.since)}` : `Invited ${date(member.since)}, not accepted yet`}</p>
                {member.stats && (
                  <p className="mt-1 text-zinc-300">
                    {member.stats.running} running{member.stats.liveRunning > 0 ? ` (${member.stats.liveRunning} live)` : ""}
                    {member.stats.paused > 0 ? `, ${member.stats.paused} paused` : ""}
                    {member.stats.tradingHalted ? " · trading halted" : ""}
                    {` · last 30 days: ${member.stats.closedTrades30d} trades`}
                    {member.stats.netR30d !== null ? `, ${r(member.stats.netR30d)}` : ""}
                  </p>
                )}
              </div>
              {confirming === member.id ? (
                <span className="inline-flex gap-1">
                  <Button size="sm" disabled={busy} onClick={() => void call(() => fetch(`/api/team?id=${member.id}`, { method: "DELETE" }), member.status === "active" ? "Member removed." : "Invite cancelled.")}>Yes, {member.status === "active" ? "remove" : "cancel"}</Button>
                  <Button size="sm" variant="outline" onClick={() => setConfirming(null)}>No</Button>
                </span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirming(member.id)}>{member.status === "active" ? "Remove" : "Cancel invite"}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {members.some((member) => member.status === "active") && (
        <p className="mt-3 text-[12px]">
          <a href="/api/team/activity?days=90" download className="text-brand-300 hover:underline">Download the team&apos;s activity, last 90 days (CSV)</a>
        </p>
      )}
    </section>
  );
}
