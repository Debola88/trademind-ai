"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiCall } from "@/lib/client/http";
import { AdminHeading } from "./admin-shell";
import { dateTime } from "./admin-format";

type Entry = { id: string; adminEmail: string; action: string; target: string | null; detail: unknown; createdAt: string };

/** Plain-English names for what was done. Unknown actions show their code. */
const ACTION_LABELS: Record<string, string> = {
  "email.broadcast": "Sent a broadcast email",
  "email.terms_notice": "Sent the terms-change notice",
  "email.test_send": "Sent a test email",
  "notification.team_send": "Sent a bell notification",
  "announcement.create": "Posted an announcement banner",
  "announcement.end": "Ended an announcement banner",
  "community.dismiss": "Dismissed a report",
  "community.delete": "Deleted a reported message",
  "community.timeout": "Muted a member",
  "community.ban": "Banned a member from posting",
  "community.lift": "Lifted a mute or ban",
  "community.channel_create": "Created a channel",
  "community.channel_update": "Changed a channel",
  "community.channel_archive": "Archived a channel",
  "community.channel_restore": "Restored a channel",
  "user.create": "Created an account",
  "user.bulk_create": "Created accounts from a list",
  "user.delete": "Deleted an account",
  "user.export": "Downloaded an account's data",
  "user.username": "Changed a username",
  "user.email": "Changed an email address",
  "user.reset_password": "Sent a password reset",
  "user.password_link": "Created a password link (owner)",
  "user.resend_confirmation": "Resent the email confirmation",
  "user.sign_out": "Signed someone out everywhere",
  "user.disable": "Disabled an account",
  "user.enable": "Enabled an account",
  "user.note": "Added a staff note",
  "user.plan.free": "Set the plan to Free",
  "user.plan.pro": "Gave Pro",
  "user.plan.comp": "Gave free Pro",
  "user.plan.trial": "Changed a trial",
  "user.plan.end_trial": "Ended a trial",
  "user.community.timeout": "Muted a member",
  "user.community.ban": "Banned a member from posting",
  "user.community.lift": "Lifted a mute or ban",
  "strategy.view": "Opened a strategy",
  "strategy.copy": "Copied a strategy",
  "strategy.verify": "Verified a strategy's test",
  "strategy.verify_batch": "Verified strategy tests",
  "staff.set": "Changed staff access",
  "staff.remove": "Removed staff access",
  "staff.presets": "Changed staff presets",
  "settings.plan_limits": "Changed plan limits",
  "trading.pause_deployment": "Paused a user's strategy",
  "trading.global_pause": "Paused all broker trading",
  "trading.global_resume": "Resumed broker trading",
  "money.export": "Exported the payments ledger",
  "feedback.done": "Marked feedback as handled",
  "feedback.reopen": "Reopened feedback",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where the entry's target can be opened, when it is a user or a strategy. */
function targetLink(entry: Entry): string | null {
  if (!entry.target || !UUID.test(entry.target)) return null;
  if (entry.action === "user.delete") return null; // the account no longer exists
  // These record the account they acted on (a paused strategy records its owner).
  const onAccount = entry.action.startsWith("user.") || ["community.lift", "staff.set", "staff.remove", "trading.pause_deployment"].includes(entry.action);
  if (onAccount) return `/admin/users/${entry.target}`;
  if (entry.action.startsWith("strategy.")) return `/admin/strategies/${entry.target}`;
  return null;
}

const hasDetail = (detail: unknown) => detail !== null && detail !== undefined && !(typeof detail === "object" && Object.keys(detail as object).length === 0);

/** Every action taken with admin rights, newest first. Read-only. */
export function AuditLog() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    apiCall<{ entries: Entry[] }>("/api/admin/audit")
      .then((result) => setEntries(result.entries))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "The audit log could not be loaded."));
  }, []);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!entries || !term) return entries;
    return entries.filter((entry) => [entry.adminEmail, entry.action, ACTION_LABELS[entry.action] ?? "", entry.target ?? "", JSON.stringify(entry.detail ?? "")].some((value) => value.toLowerCase().includes(term)));
  }, [entries, search]);

  return (
    <div>
      <AdminHeading title="Audit log" description="Every action taken with admin rights, newest first (the latest 200). Entries cannot be edited or removed from the app. Open an entry to see exactly what changed." />
      <input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by staff email, action or account"
        className="mb-3 h-8 w-full max-w-80 rounded-md border border-zinc-700 bg-zinc-950/80 px-2.5 text-[12px] text-zinc-100"
        aria-label="Search the audit log"
      />
      {error && <p className="rounded-lg border border-rose-400/30 bg-rose-950/20 px-3 py-2 text-[12px] text-rose-200" role="alert">{error}</p>}
      {entries === null && !error && <div className="h-40 animate-pulse rounded-xl bg-zinc-900/50" />}
      {shown?.length === 0 && <p className="text-[12px] text-zinc-500">{entries?.length ? "Nothing matches that search." : "No admin actions yet."}</p>}
      {shown && shown.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-zinc-800">
          <table className="w-full min-w-160 text-left text-[12px]">
            <thead className="text-[10px] text-zinc-500">
              <tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Who</th><th className="px-3 py-2 font-medium">What</th><th className="px-3 py-2 font-medium">On</th><th className="px-3 py-2 font-medium"><span className="sr-only">Details</span></th></tr>
            </thead>
            <tbody>
              {shown.map((entry) => {
                const link = targetLink(entry);
                const expanded = open === entry.id;
                return (
                  <Fragment key={entry.id}>
                    <tr className="align-top">
                      <td className="whitespace-nowrap px-3 py-2 text-zinc-400">{dateTime(entry.createdAt)}</td>
                      <td className="px-3 py-2 text-zinc-300">{entry.adminEmail}</td>
                      <td className="px-3 py-2 text-zinc-100">{ACTION_LABELS[entry.action] ?? entry.action}</td>
                      <td className="max-w-64 truncate px-3 py-2 font-mono text-[11px] text-zinc-500" title={entry.target ?? ""}>
                        {link ? <Link href={link} className="text-brand-300 hover:underline">{entry.target?.slice(0, 8)}…</Link> : entry.target ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {hasDetail(entry.detail) && (
                          <button type="button" onClick={() => setOpen(expanded ? null : entry.id)} aria-expanded={expanded} className="text-[11px] text-brand-300 hover:underline">
                            {expanded ? "Hide details" : "Show details"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={5} className="px-3 pb-3">
                          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md border border-zinc-800 bg-zinc-950/70 p-3 font-mono text-[11px] leading-5 text-zinc-300">{JSON.stringify(entry.detail, null, 2)}</pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
