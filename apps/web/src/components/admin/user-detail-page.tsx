"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { AdminUserRow } from "@trademind/api/lib/admin/users";
import { ADMIN_TABS } from "@trademind/shared/permissions";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { useConfirm } from "../ui/confirm-dialog";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { ago, dateTime, day, Pill, planLabel, rValue, Section, STATUS_TONE } from "./admin-format";
import { AdminUsernameField } from "./create-account-dialog";

type Detail = {
  user: AdminUserRow;
  permissions: string[];
  deployments: Array<{ id: string; name: string; mode: string; status: string; instruments: string[]; paused_reason: string | null; created_at: string; last_run_at: string | null }>;
  paperTrades: Array<{ id: string; symbol: string; side: string; status: string; pnl: number | null; risk: number | null; exit_reason: string | null; opened_at: string; strategy: string }>;
  brokerOrders: Array<{ id: string; symbol: string; direction: string; state: string; pnl: number | null; risk: number | null; currency: string; exit_reason: string | null; error: string | null; created_at: string; environment: string | null }>;
  connections: Array<{ id: string; broker: string; environment: string; label: string; status: string; last_error: string | null }>;
  notes: Array<{ id: string; author_email: string; body: string; created_at: string }>;
  actions: Array<{ id: string; admin_email: string; action: string; created_at: string }>;
  subscriptions: Array<{ provider: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean }>;
};

type Abilities = { plans: boolean; support: boolean; disable: boolean; strategies: boolean; remove?: boolean; moderate?: boolean };

const in30 = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const r = (pnl: number | null, risk: number | null) => (pnl !== null && risk ? rValue(pnl / risk) : "—");

function Rows({ children, empty, colSpan }: { children: ReactNode[]; empty: string; colSpan: number }) {
  return <tbody className="divide-y divide-zinc-900">{children.length ? children : <tr><td colSpan={colSpan} className="py-3 text-zinc-500">{empty}</td></tr>}</tbody>;
}

function PlanDialog({ user, onClose, onSave }: { user: AdminUserRow; onClose: () => void; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [kind, setKind] = useState<"free" | "pro" | "comp" | "trial" | "end_trial">("comp");
  const [until, setUntil] = useState(in30());
  const [noEnd, setNoEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      const at = new Date(`${until}T23:59:59Z`).toISOString();
      if (kind === "comp") await onSave({ action: "plan", kind: "comp", until: noEnd ? "none" : at });
      else if (kind === "trial") await onSave({ action: "plan", kind: "trial", until: at });
      else if (kind === "end_trial") await onSave({ action: "plan", kind: "trial", until: null });
      else await onSave({ action: "plan", kind });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The plan could not be changed.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-110">
        <DialogHeader><DialogTitle className="text-sm font-semibold">Change plan · now {planLabel(user)}</DialogTitle></DialogHeader>
        <fieldset className="mt-3 space-y-1.5 text-[12px] text-zinc-300">
          {([["comp", "Pro, free until a date"], ["pro", "Pro (until you change it)"], ["free", "Free (ends Pro given by hand and free Pro)"], ["trial", "Trial until a date"], ["end_trial", "End the trial now"]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2"><input type="radio" name="plan-kind" checked={kind === value} onChange={() => setKind(value)} className="accent-brand-300" /> {label}</label>
          ))}
        </fieldset>
        {(kind === "comp" || kind === "trial") && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
            <input type="date" value={until} disabled={noEnd} min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} onChange={(event) => setUntil(event.target.value)} className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[12px] text-zinc-100" aria-label="Ends on" />
            {kind === "comp" && <label className="flex items-center gap-1.5"><input type="checkbox" checked={noEnd} onChange={(event) => setNoEnd(event.target.checked)} /> No end date</label>}
          </div>
        )}
        {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Corrects the account's email. Typed twice, because a typo is usually why it needs changing. */
function EmailDialog({ user, onClose, onSave }: { user: AdminUserRow; onClose: () => void; onSave: (email: string) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clean = email.trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  const matches = clean === again.trim().toLowerCase();
  const problem = !email ? "" : !valid ? "That does not look like an email address." : again && !matches ? "The two addresses do not match." : clean === user.email ? "That is already their email address." : "";
  const field = "mt-1 h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-[13px] text-zinc-100";
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-110">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Change email</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Now: <span className="font-mono text-zinc-200">{user.email}</span>. They sign in with the new address from now on. Any unused links sent to the old address stop working. You will be asked for your authenticator code.
          </DialogDescription>
        </DialogHeader>
        <label className="mt-3 block text-[11px] text-zinc-300">New email<input type="email" value={email} onChange={(event) => setEmail(event.target.value.slice(0, 254))} autoComplete="off" className={field} /></label>
        <label className="mt-3 block text-[11px] text-zinc-300">Type it again<input type="email" value={again} onChange={(event) => setAgain(event.target.value.slice(0, 254))} onPaste={(event) => event.preventDefault()} autoComplete="off" className={field} /></label>
        {(problem || error) && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error || problem}</p>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" disabled={busy || !valid || !matches || clean === user.email} onClick={() => { setBusy(true); setError(""); onSave(clean).then(onClose, (cause) => { setError(cause instanceof Error ? cause.message : "Not saved."); setBusy(false); }); }}>{busy ? "Saving…" : "Save email"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UsernameDialog({ user, onClose, onSave }: { user: AdminUserRow; onClose: () => void; onSave: (username: string) => Promise<void> }) {
  const [value, setValue] = useState(user.username ?? "");
  const [usable, setUsable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-100">
        <DialogHeader><DialogTitle className="text-sm font-semibold">{user.username ? "Change username" : "Give a username"}</DialogTitle></DialogHeader>
        <div className="mt-3"><AdminUsernameField value={value} onChange={setValue} forUser={user.id} onUsable={setUsable} /></div>
        {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" disabled={busy || !usable} onClick={() => { setBusy(true); onSave(value).then(onClose, (cause) => { setError(cause instanceof Error ? cause.message : "Not saved."); setBusy(false); }); }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UserDetailPage({ id, can: abilities }: { id: string; can: Abilities }) {
  const call = useAdminApi();
  const [confirm, confirmDialog] = useConfirm();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"plan" | "username" | "email" | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    call<Detail>(`/api/admin/users/${id}`).then(setData, (cause) => setError(cause instanceof Error ? cause.message : "This account could not be loaded."));
  }, [call, id]);
  useEffect(load, [load]);

  const act = async (body: Record<string, unknown>, done: string) => {
    const result = await call<{ emailSent?: boolean }>(`/api/admin/users/${id}`, { method: "POST", body });
    setNotice(result.emailSent === false ? `${done} (the email could not be sent from here; in development it is printed in the server log).` : done);
    load();
  };
  const run = (body: Record<string, unknown>, done: string) => act(body, done).catch((cause) => setNotice(cause instanceof Error ? cause.message : "That did not work."));

  if (error) return <p className="text-[12px] text-rose-300" role="alert">{error}</p>;
  if (!data) return <div className="h-64 animate-pulse rounded-xl bg-zinc-900/50" />;
  const { user } = data;
  const tabLabels = (permissions: string[]) => ADMIN_TABS.filter((tab) => permissions.includes(tab.view)).map((tab) => tab.label).join(", ");

  return (
    <div className="space-y-4">
      {confirmDialog}
      <Link href="/admin/users" className="inline-flex items-center gap-1 text-[12px] text-zinc-400 hover:text-zinc-100"><ArrowLeft size={12} /> Users</Link>
      <AdminHeading
        title={user.username ? `@${user.username}` : user.email}
        description={[user.email, user.displayName, `joined ${day(user.joinedAt)}`, `last seen ${ago(user.lastSeenAt)}`]
          .filter(Boolean)
          // Each part stays on one line; the line breaks only between parts.
          .map((part) => String(part).replace(/ /g, " "))
          .join(" · ")}
      />
      {notice && <p className="rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-[12px] text-zinc-200" role="status">{notice}</p>}

      <Section title="Account">
        <dl className="grid gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-zinc-500">Plan</dt><dd className="text-zinc-100">{planLabel(user)}</dd></div>
          <div><dt className="text-zinc-500">Status</dt><dd><Pill tone={STATUS_TONE[user.status]}>{user.status}</Pill>{user.mutedUntil && <span className="ml-2 text-[11px] text-zinc-400">muted until {dateTime(user.mutedUntil)}</span>}</dd></div>
          <div><dt className="text-zinc-500">Account type</dt><dd className="text-zinc-100">{user.role === "superadmin" ? "Owner" : user.role === "staff" ? `Staff: ${tabLabels(data.permissions) || "no tabs"}` : "User"}</dd></div>
          <div><dt className="text-zinc-500">Country</dt><dd className="text-zinc-100">{user.country ?? "—"}</dd></div>
          <div><dt className="text-zinc-500">Terms accepted</dt><dd className="text-zinc-100">{user.termsAcceptedAt ? day(user.termsAcceptedAt) : "Not yet (asked at next sign-in)"}</dd></div>
          <div><dt className="text-zinc-500">Active days (last 30)</dt><dd className="text-zinc-100">{user.activeDays30}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          {abilities.plans && <Button size="sm" variant="secondary" onClick={() => setDialog("plan")}>Change plan</Button>}
          {abilities.support && user.role !== "superadmin" && <Button size="sm" variant="secondary" onClick={() => setDialog("email")}>Change email</Button>}
          {abilities.support && <Button size="sm" variant="secondary" onClick={() => setDialog("username")}>{user.username ? "Change username" : "Give a username"}</Button>}
          {abilities.support && <Button size="sm" variant="secondary" onClick={() => void run({ action: "reset_password" }, "A password reset link was sent.")}>Send password reset</Button>}
          {abilities.support && user.status === "unconfirmed" && <Button size="sm" variant="secondary" onClick={() => void run({ action: "resend_confirmation" }, "The confirmation email was sent again.")}>Resend confirmation</Button>}
          {abilities.support && <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: "Sign them out everywhere?", body: "Every device they are signed in on is signed out.", confirmLabel: "Sign out" })) void run({ action: "sign_out" }, "Signed out everywhere."); }}>Sign out everywhere</Button>}
          {abilities.disable && user.role !== "superadmin" && (user.status === "disabled" ? (
            <Button size="sm" variant="ghost" onClick={() => void run({ action: "enable" }, "The account can sign in again.")}>Enable account</Button>
          ) : (
            <Button size="sm" variant="ghost" className="text-rose-200" onClick={async () => { if (await confirm({ title: "Disable this account?", body: "They are signed out and cannot sign in until it is enabled again. Nothing is deleted.", confirmLabel: "Disable", tone: "danger" })) void run({ action: "disable" }, "The account is disabled."); }}>Disable account</Button>
          ))}
          {abilities.moderate && user.role === "user" && (user.mutedUntil ? (
            <Button size="sm" variant="ghost" onClick={() => void run({ action: "community_lift" }, "They can post in the community again.")}>Lift community mute/ban</Button>
          ) : (
            ([["timeout", 24, "Mute 24 h"], ["timeout", 168, "Mute 7 days"], ["ban", 0, "Ban from posting"]] as const).map(([restriction, hours, label]) => (
              <Button key={label} size="sm" variant="ghost" className={restriction === "ban" ? "text-rose-200" : undefined} onClick={() => {
                const reason = window.prompt(`${label}: why? This is kept in the moderation log.`);
                if (reason?.trim()) void run({ action: "community_restrict", restriction, hours, reason }, restriction === "ban" ? "Banned from posting in the community." : `Muted for ${hours === 24 ? "24 hours" : "7 days"}.`);
              }}>{label}</Button>
            ))
          ))}
          {abilities.remove && user.role !== "superadmin" && <PasswordLink id={id} disabled={user.status === "disabled"} />}
          {abilities.remove && user.role !== "superadmin" && <DeleteAccount id={id} email={user.email} />}
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Running strategies" actions={abilities.strategies && <Link href={`/admin/strategies?owner=${encodeURIComponent(user.username ?? user.email)}`} className="text-[11px] text-brand-300 hover:underline">All {user.strategies} saved</Link>}>
          <table className="w-full text-left text-[12px]">
            <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 font-medium">Strategy</th><th className="py-1 font-medium">Mode</th><th className="py-1 font-medium">Markets</th><th className="py-1 font-medium">Status</th></tr></thead>
            <Rows empty="Nothing running." colSpan={4}>
              {data.deployments.map((item) => (
                <tr key={item.id}><td className="py-1.5 text-zinc-200">{item.name}</td><td>{item.mode}</td><td>{item.instruments.join(", ")}</td><td title={item.paused_reason ?? undefined}>{item.status}</td></tr>
              ))}
            </Rows>
          </table>
        </Section>
        <Section title="Broker connections">
          <ul className="space-y-1 text-[12px]">
            {data.connections.length === 0 && <li className="text-zinc-500">None.</li>}
            {data.connections.map((item) => (
              <li key={item.id} className="flex justify-between gap-2"><span className="text-zinc-200">{item.label}</span><span className="text-zinc-400">{item.environment} · <Pill tone={item.status === "active" ? "green" : "red"}>{item.status}</Pill></span></li>
            ))}
          </ul>
          {data.subscriptions.length > 0 && (
            <>
              <h3 className="mt-4 text-[11px] font-medium text-zinc-400">Subscriptions</h3>
              <ul className="mt-1 space-y-1 text-[12px]">
                {data.subscriptions.map((item, index) => <li key={index} className="text-zinc-300">{item.provider} · {item.status}{item.cancel_at_period_end ? " · cancels" : ""} · period ends {day(item.current_period_end)}</li>)}
              </ul>
            </>
          )}
        </Section>
      </div>

      <Section title="Trades">
        <div className="overflow-x-auto">
          <table className="w-full min-w-140 text-left text-[12px]">
            <thead className="text-[10px] text-zinc-500"><tr><th className="py-1 font-medium">When</th><th className="py-1 font-medium">Where</th><th className="py-1 font-medium">Market</th><th className="py-1 font-medium">Side</th><th className="py-1 font-medium">State</th><th className="py-1 text-right font-medium">Result</th></tr></thead>
            <Rows empty="No trades yet." colSpan={6}>
              {[
                ...data.brokerOrders.map((item) => ({ key: item.id, when: item.created_at, where: `Broker (${item.environment ?? "?"})`, symbol: item.symbol, side: item.direction, state: item.error ? `${item.state}: ${item.error.slice(0, 60)}` : item.state, result: r(item.pnl, item.risk) })),
                ...data.paperTrades.map((item) => ({ key: item.id, when: item.opened_at, where: `Paper · ${item.strategy}`, symbol: item.symbol, side: item.side, state: item.exit_reason ?? item.status, result: r(item.pnl, item.risk) })),
              ]
                .sort((a, b) => b.when.localeCompare(a.when))
                .slice(0, 50)
                .map((item) => (
                  <tr key={item.key}><td className="py-1.5 text-zinc-400">{dateTime(item.when)}</td><td>{item.where}</td><td>{item.symbol}</td><td>{item.side}</td><td>{item.state}</td><td className="text-right font-mono tabular-nums">{item.result}</td></tr>
                ))}
            </Rows>
          </table>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Notes (staff only)">
          {abilities.support && (
            <form className="mb-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); if (note.trim()) void act({ action: "note", body: note }, "Note added.").then(() => setNote(""), (cause) => setNotice(cause instanceof Error ? cause.message : "Not saved.")); }}>
              <input value={note} onChange={(event) => setNote(event.target.value.slice(0, 2000))} placeholder="Add a note" className="h-8 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[12px] text-zinc-100" />
              <Button size="sm" type="submit" disabled={!note.trim()}>Add</Button>
            </form>
          )}
          <ul className="space-y-2 text-[12px]">
            {data.notes.length === 0 && <li className="text-zinc-500">No notes.</li>}
            {data.notes.map((item) => <li key={item.id}><p className="whitespace-pre-wrap text-zinc-200">{item.body}</p><p className="text-[10px] text-zinc-500">{item.author_email} · {dateTime(item.created_at)}</p></li>)}
          </ul>
        </Section>
        <Section title="What staff did to this account">
          <ul className="space-y-1 text-[12px]">
            {data.actions.length === 0 && <li className="text-zinc-500">Nothing yet.</li>}
            {data.actions.map((item) => <li key={item.id} className="flex justify-between gap-2"><span className="text-zinc-200">{item.action}</span><span className="text-[11px] text-zinc-500">{item.admin_email} · {dateTime(item.created_at)}</span></li>)}
          </ul>
        </Section>
      </div>

      {dialog === "plan" && <PlanDialog user={user} onClose={() => setDialog(null)} onSave={(body) => act(body, "Plan changed.")} />}
      {dialog === "email" && <EmailDialog user={user} onClose={() => setDialog(null)} onSave={(email) => act({ action: "email", email }, `Email changed to ${email}.`)} />}
      {dialog === "username" && <UsernameDialog user={user} onClose={() => setDialog(null)} onSave={(username) => act({ action: "username", username }, "Username saved.")} />}
    </div>
  );
}

/** Owner only: download everything held about the account, then delete it for good. */
function DeleteAccount({ id, email }: { id: string; email: string }) {
  const call = useAdminApi();
  const [open, setOpen] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setError("");
    try {
      const data = await call<unknown>(`/api/admin/users/${id}/export`, { method: "POST" });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `corratrade-account-${email}-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The data could not be downloaded.");
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await call(`/api/admin/users/${id}`, { method: "DELETE", body: { confirmEmail: typed } });
      window.location.href = "/admin/users";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The account could not be deleted.");
      setBusy(false);
    }
  }

  if (!open) return <Button size="sm" variant="ghost" className="text-rose-300" onClick={() => setOpen(true)}>Delete account…</Button>;
  return (
    <div className="mt-2 w-full rounded-md border border-rose-500/40 bg-rose-950/20 p-3 text-[12px]">
      <p className="text-rose-100">This permanently deletes the account and everything it owns: strategies, tests, running strategies, trades, messages and billing records. It cannot be undone. The audit log keeps a note that you did it.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => void download()}>{downloaded ? "Downloaded ✓ (again)" : "1. Download their data first"}</Button>
        <input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={`2. Type ${email}`} className="h-8 w-64 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100" aria-label="Type the email address to confirm" />
        <Button size="sm" className="bg-rose-600 text-white hover:bg-rose-500" disabled={busy || !downloaded || typed.trim().toLowerCase() !== email.toLowerCase()} onClick={() => void remove()}>{busy ? "Deleting…" : "3. Delete for good"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {error && <p className="mt-2 text-rose-300" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Owner only: a one-time link that lets this person choose their password,
 * to send yourself (WhatsApp, text) when email is not available. Anyone with
 * the link can set the password, so send it only to them.
 */
function PasswordLink({ id, disabled }: { id: string; disabled: boolean }) {
  const call = useAdminApi();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const result = await call<{ link: string }>(`/api/admin/users/${id}`, { method: "POST", body: { action: "password_link" } });
      setLink(result.link);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The link could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Copy did not work here; select the link and copy it by hand.");
    }
  }

  if (!link) {
    return (
      <span className="inline-flex flex-col">
        <Button size="sm" variant="secondary" onClick={() => void create()} disabled={busy || disabled} title={disabled ? "Enable the account first" : undefined}>
          {busy ? "Creating…" : "Get password link"}
        </Button>
        {error && <span className="mt-1 text-[11px] text-rose-300" role="alert">{error}</span>}
      </span>
    );
  }
  return (
    <div className="mt-2 w-full rounded-md border border-amber-500/40 bg-amber-950/20 p-3 text-[12px]">
      <p className="text-amber-100">Send this link to them yourself (WhatsApp, text). They open it and choose their own password. It works once and expires in 7 days. Anyone who has it can set the password, so send it only to them. Making a new link cancels this one.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input readOnly value={link} onFocus={(event) => event.target.select()} className="h-8 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-[11px] text-zinc-100" aria-label="Password link" />
        <Button size="sm" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setLink(null)}>Done</Button>
      </div>
      {error && <p className="mt-2 text-rose-300" role="alert">{error}</p>}
    </div>
  );
}
