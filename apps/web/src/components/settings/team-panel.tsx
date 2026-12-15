"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { PanelTitle } from "../pages/shared";
import type { TeamMemberView } from "@trademind/api/lib/team/store";

type TeamState = { seats: number; included: number; purchased: number; paidFor: number; idleSeats: boolean; providers: string[]; buy: { stripe: boolean; paystack: boolean }; members: TeamMemberView[]; membership: { ownerEmail: string; since: string } | null };

const date = (iso: string) => iso.slice(0, 10);
const r = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}R`;

/** Invite people to share the plan, see what they run, or leave the team you joined. */
export function TeamPanel() {
  const [state, setState] = useState<TeamState | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [seatCount, setSeatCount] = useState("1");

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

  // Coming back from payment: the provider tells us a moment later, so look again until the seats show up.
  // Read once (not inside the effect) so a development double-run does not lose it after the address is cleaned.
  const returned = useRef(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("seats"));
  useEffect(() => {
    const result = returned.current;
    if (!result) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has("seats")) {
      params.delete("seats");
      const rest = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    }
    if (result === "cancelled") {
      returned.current = null;
      return void toast.info("Checkout cancelled. You were not charged.");
    }
    if (result !== "success") return;
    // The seats paid for before checkout, saved when the owner left for the payment page.
    const stored = window.sessionStorage.getItem("seatsBefore");
    const before = stored === null ? null : Number(stored);
    let tries = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const toastId = toast.loading("Payment received. Waiting for the provider to confirm your seats…");
    const poll = async () => {
      let paid: number | null = null;
      try {
        const response = await fetch("/api/team", { cache: "no-store" });
        if (response.ok) {
          const next = (await response.json()) as TeamState;
          setState(next);
          paid = next.paidFor;
        }
      } catch {
        /* try again */
      }
      if (stopped) return;
      if (before !== null && paid !== null && paid > before) {
        window.sessionStorage.removeItem("seatsBefore");
        return void toast.success("Your seats are ready. Invite people below.", { id: toastId });
      }
      if (++tries >= 12) return void toast.info("Still waiting on the provider. Your seats will appear here once it confirms, usually within a few minutes. Reload to check.", { id: toastId });
      timer = setTimeout(poll, 4000);
    };
    timer = setTimeout(poll, 0);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      toast.dismiss(toastId);
    };
  }, []);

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

  async function buySeats(provider: "stripe" | "paystack") {
    const seats = Number(seatCount);
    if (!Number.isInteger(seats) || seats < 1 || seats > 20) return void toast.error("Choose between 1 and 20 seats.");
    const body = (await call(() => fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, kind: "seats", seats }) }), "Taking you to payment…")) as { url?: string } | null;
    if (body?.url) {
      window.sessionStorage.setItem("seatsBefore", String(state?.paidFor ?? 0));
      window.location.assign(body.url);
    }
  }

  async function manageSeats(action: "portal" | "cancel") {
    const body = (await call(() => fetch(action === "portal" ? "/api/billing/portal" : "/api/billing/cancel-seats", { method: "POST" }), action === "portal" ? "Opening billing…" : "Seats will not renew.")) as { url?: string } | null;
    if (body?.url) window.location.assign(body.url);
  }

  if (!state) return null;
  const { seats, members, membership, included, purchased } = state;
  const canBuy = state.buy.stripe || state.buy.paystack;
  if (seats <= 0 && members.length === 0 && !membership && !canBuy && state.paidFor <= 0) return null;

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
      <PanelTitle title="Team" subtitle={`${used} of ${seats > 100 ? "unlimited" : seats} seats used${seats <= 100 && (included > 0 || purchased > 0) ? ` (${included} included, ${purchased} bought)` : ""}. Members get your plan's features.`} />
      <p className="text-[12px] leading-5 text-zinc-400">
        Each member keeps their own strategies and broker accounts. You can see which strategies they run, and their orders and activity from the day they join, read only. You cannot trade for them, edit their strategies, or see their broker passwords or balances, and they are told this before they join.
      </p>
      {state.idleSeats && (
        <div role="alert" className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-[12px] leading-5 text-amber-100">
          <p className="font-medium">Your seats are not working, and you are still being charged for them.</p>
          <p>Seats only work while you have a Pro plan of your own that a team can share (a free trial cannot be shared). Your members are not sharing the plan right now. Subscribe to Pro to bring them back, or stop the seats so they stop billing.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {state.providers.includes("stripe") && <Button size="sm" variant="outline" disabled={busy} onClick={() => void manageSeats("portal")}>Cancel seats</Button>}
            {state.providers.includes("paystack") && <Button size="sm" variant="outline" disabled={busy} onClick={() => void manageSeats("cancel")}>Stop renewing seats</Button>}
          </div>
        </div>
      )}
      {(canBuy || state.paidFor > 0) && !state.idleSeats && (
        <div className="mt-3 rounded-md border border-zinc-800 p-3 text-[12px] leading-5 text-zinc-300">
          <p className="font-medium text-zinc-100">Buy seats</p>
          {state.buy.stripe || state.buy.paystack ? <p className="text-zinc-400">Seats are a monthly subscription of their own, billed per seat. Each member you add uses one.</p> : <p className="text-zinc-400">You have {state.paidFor} bought seat{state.paidFor === 1 ? "" : "s"}.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {canBuy && <Input type="number" min={1} max={20} value={seatCount} onChange={(event) => setSeatCount(event.target.value)} aria-label="Number of seats" className="h-8 w-20 text-[12px]" />}
            {(["stripe", "paystack"] as const).filter((provider) => state.buy[provider]).map((provider) => (
              <Button key={provider} size="sm" disabled={busy} onClick={() => void buySeats(provider)}>
                {provider === "stripe" ? "Buy with card" : "Buy with Paystack"}
              </Button>
            ))}
            {state.providers.includes("stripe") && <Button size="sm" variant="outline" disabled={busy} onClick={() => void manageSeats("portal")}>Change or cancel seats</Button>}
            {state.providers.includes("paystack") && <Button size="sm" variant="outline" disabled={busy} onClick={() => void manageSeats("cancel")}>Stop renewing seats</Button>}
          </div>
        </div>
      )}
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
                {member.overLimit && <p className="text-amber-200">Not sharing the plan: there is no free seat. Buy a seat or remove someone.</p>}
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
