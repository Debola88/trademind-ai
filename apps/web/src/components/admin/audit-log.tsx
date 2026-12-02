"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiCall } from "@/lib/client/http";
import { StackTable } from "../ui/stack-table";

type Entry = { id: string; adminEmail: string; action: string; target: string | null; detail: unknown; createdAt: string };

const ACTION_LABELS: Record<string, string> = {
  "email.broadcast": "Sent a broadcast email",
  "email.terms_notice": "Sent the terms-change notice",
  "email.test_send": "Sent a test email",
  "community.dismiss": "Dismissed a report",
  "community.delete": "Deleted a reported message",
  "community.timeout": "Suspended a member from posting",
  "community.ban": "Banned a member",
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Every action taken with admin rights, newest first. Read-only. */
export function AuditLog() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiCall<{ entries: Entry[] }>("/api/admin/audit")
      .then((result) => setEntries(result.entries))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "The audit log could not be loaded."));
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">Admin</div>
          <h1 className="text-[26px] font-semibold tracking-tight text-zinc-50">Audit log</h1>
          <p className="mt-1 text-[12px] text-zinc-400">Every action taken with admin rights. Entries cannot be edited or removed from the app.</p>
        </div>
        <Link href="/admin/emails" className="text-[12px] text-brand-300 hover:underline">Email tools</Link>
      </div>
      {error && <p className="rounded-lg border border-rose-400/30 bg-rose-950/20 px-3 py-2 text-[12px] text-rose-200" role="alert">{error}</p>}
      {entries === null && !error && <p className="text-[12px] text-zinc-500">Loading…</p>}
      {entries?.length === 0 && <p className="text-[12px] text-zinc-500">No admin actions yet.</p>}
      {entries && entries.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-zinc-800">
          <StackTable className="w-full min-w-160 text-left text-[12px]">
            <thead className="border-b border-zinc-800 text-[11px] text-zinc-500">
              <tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Admin</th><th className="px-3 py-2 font-medium">Action</th><th className="px-3 py-2 font-medium">On</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {entries.map((entry) => (
                <tr key={entry.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-zinc-400 tabular-nums">{when(entry.createdAt)}</td>
                  <td className="px-3 py-2 text-zinc-300">{entry.adminEmail}</td>
                  <td className="px-3 py-2 text-zinc-100">{ACTION_LABELS[entry.action] ?? entry.action}</td>
                  <td className="max-w-60 truncate px-3 py-2 font-mono text-[11px] text-zinc-500" title={entry.target ?? ""}>{entry.target ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </StackTable>
        </div>
      )}
    </main>
  );
}
