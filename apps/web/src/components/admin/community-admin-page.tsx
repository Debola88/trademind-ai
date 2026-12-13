"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useConfirm } from "../ui/confirm-dialog";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { dateTime, day, Pill, Section, Stat } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Data = {
  reports: Array<{ id: string; reason: string; detail: string | null; status: string; created_at: string; message_id: string | null; body: string | null; message_deleted: boolean; reported_id: string | null; reported: string | null; reporter: string | null; resolved_by: string | null }>;
  actions: Array<{ id: string; action: string; until: string | null; reason: string | null; created_at: string; moderator: string | null; target: string | null }>;
  restricted: Array<{ id: string; email: string; username: string | null; community_banned_until: string }>;
  channels: Array<{ id: string; slug: string; topic: string; read_only: boolean; position: number; archived_at: string | null; messages: number; last_message_at: string | null }>;
  stats: { messages_7: number; posters_7: number; dms_7: number; connections: number; usernames: number };
};

export function CommunityAdminPage({ canModerate, canChannels }: { canModerate: boolean; canChannels: boolean }) {
  const call = useAdminApi();
  const [confirm, confirmDialog] = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [notice, setNotice] = useState("");
  const [newChannel, setNewChannel] = useState({ slug: "", topic: "" });
  const load = useCallback(() => {
    call<Data>("/api/admin/community").then(setData, (cause) => setError(cause instanceof Error ? cause.message : "The community could not be loaded."));
  }, [call]);
  useEffect(load, [load]);

  const act = (path: string, body: Record<string, unknown>, done: string) =>
    call(path, { method: "POST", body }).then(() => { setNotice(done); load(); }, (cause) => setNotice(cause instanceof Error ? cause.message : "That did not work."));

  async function decide(report: Data["reports"][number], action: "dismiss" | "delete" | "timeout" | "ban") {
    if (action === "ban" && !(await confirm({ title: `Ban @${report.reported} from posting?`, body: "They can still read, but cannot post or message anyone. Recorded in the moderation log.", confirmLabel: "Ban", tone: "danger" }))) return;
    void act("/api/community/moderation", { reportId: report.id, action, hours: action === "timeout" ? 24 : undefined }, "Report handled.");
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <AdminHeading title="Community" description="Reports, the moderation log, muted and banned traders, and channels." />
      {notice && <p className="rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-2 text-[12px] text-zinc-200" role="status">{notice}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Channel messages (7 days)" value={data.stats.messages_7} />
            <Stat label="People posting (7 days)" value={data.stats.posters_7} />
            <Stat label="Direct messages (7 days)" value={data.stats.dms_7} />
            <Stat label="Connections" value={data.stats.connections} />
            <Stat label="Usernames chosen" value={data.stats.usernames} />
          </div>
          <Section title={`Reports (${data.reports.filter((report) => report.status === "open").length} open)`}>
            <ul className="space-y-2">
              {data.reports.length === 0 && <li className="text-[12px] text-zinc-500">No reports.</li>}
              {data.reports.map((report) => (
                <li key={report.id} className="rounded-md border border-zinc-800 p-3 text-[12px]">
                  <p className="text-zinc-300">
                    <span className="text-zinc-100">@{report.reported ?? "deleted"}</span> · {report.reason.replace("_", " ")} · reported by @{report.reporter ?? "?"} · {dateTime(report.created_at)}{" "}
                    <Pill tone={report.status === "open" ? "amber" : "zinc"}>{report.status}</Pill>
                    {!report.message_id && <span className="ml-1"><Pill>about the trader</Pill></span>}
                  </p>
                  {report.body && <p className="mt-1 line-clamp-3 text-zinc-400">{report.message_deleted ? "(message deleted) " : ""}{report.body}</p>}
                  {report.detail && <p className="mt-1 text-zinc-500">“{report.detail}”</p>}
                  {report.status !== "open" && report.resolved_by && <p className="mt-1 text-[11px] text-zinc-500">Handled by {report.resolved_by}</p>}
                  {report.status === "open" && canModerate && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(["dismiss", "delete", "timeout", "ban"] as const).filter((action) => action !== "delete" || report.message_id).map((action) => (
                        <button key={action} type="button" onClick={() => void decide(report, action)} className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500">
                          {action === "timeout" ? "Mute 24 h" : action === "delete" ? "Delete message" : action[0].toUpperCase() + action.slice(1)}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Muted and banned">
              <ul className="space-y-1.5 text-[12px]">
                {data.restricted.length === 0 && <li className="text-zinc-500">Nobody.</li>}
                {data.restricted.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2">
                    <span>{row.username ? `@${row.username}` : row.email} <span className="text-zinc-500">until {new Date(row.community_banned_until).getUTCFullYear() > 2100 ? "banned" : dateTime(row.community_banned_until)}</span></span>
                    {canModerate && <button type="button" onClick={() => void act("/api/admin/community", { action: "lift", userId: row.id }, "Restriction lifted.")} className="text-[11px] text-brand-300 hover:underline">Lift</button>}
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Moderation log">
              <ul className="max-h-72 space-y-1 overflow-y-auto text-[12px]">
                {data.actions.length === 0 && <li className="text-zinc-500">Nothing yet.</li>}
                {data.actions.map((row) => <li key={row.id}><span className="text-zinc-200">{row.action}</span> @{row.target ?? "?"} <span className="text-zinc-500">by {row.moderator ?? "?"} · {dateTime(row.created_at)}{row.until ? ` · until ${day(row.until)}` : ""}</span></li>)}
              </ul>
            </Section>
          </div>
          <Section title="Channels">
            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-left text-[12px]">
                <thead className="text-[10px] text-zinc-500"><tr>{["Channel", "Topic", "Order", "Read-only", "Messages", "Last message", ""].map((label) => <th key={label} className="py-1 font-medium">{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-zinc-900">
                  {data.channels.map((channel) => (
                    <tr key={channel.id} className={channel.archived_at ? "opacity-50" : undefined}>
                      <td className="py-1.5 text-zinc-100">#{channel.slug}{channel.archived_at && <span className="ml-1"><Pill>archived</Pill></span>}</td>
                      <td>
                        {canChannels ? <input defaultValue={channel.topic} onBlur={(event) => event.target.value !== channel.topic && void act("/api/admin/community", { action: "update", id: channel.id, topic: event.target.value }, "Topic saved.")} className="h-7 w-full rounded border border-zinc-800 bg-transparent px-1.5 text-[12px]" aria-label={`Topic of #${channel.slug}`} /> : channel.topic}
                      </td>
                      <td>{canChannels ? <input type="number" defaultValue={channel.position} onBlur={(event) => Number(event.target.value) !== channel.position && void act("/api/admin/community", { action: "update", id: channel.id, position: Number(event.target.value) }, "Order saved.")} className="h-7 w-16 rounded border border-zinc-800 bg-transparent px-1.5 font-mono text-[12px]" aria-label={`Order of #${channel.slug}`} /> : channel.position}</td>
                      <td>{canChannels ? <input type="checkbox" checked={channel.read_only} onChange={(event) => void act("/api/admin/community", { action: "update", id: channel.id, readOnly: event.target.checked }, "Saved.")} aria-label={`#${channel.slug} read-only`} /> : channel.read_only ? "yes" : "no"}</td>
                      <td className="font-mono">{channel.messages}</td>
                      <td className="text-zinc-400">{dateTime(channel.last_message_at)}</td>
                      <td>{canChannels && (channel.archived_at
                        ? <button type="button" onClick={() => void act("/api/admin/community", { action: "restore", id: channel.id }, "Channel restored.")} className="text-[11px] text-brand-300 hover:underline">Restore</button>
                        : channel.slug !== "general" && <button type="button" onClick={async () => { if (await confirm({ title: `Archive #${channel.slug}?`, body: "It disappears from the channel list; its messages are kept and it can be restored.", confirmLabel: "Archive" })) void act("/api/admin/community", { action: "archive", id: channel.id }, "Channel archived."); }} className="text-[11px] text-zinc-400 hover:underline">Archive</button>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canChannels && (
              <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void act("/api/admin/community", { action: "create", slug: newChannel.slug, topic: newChannel.topic }, `#${newChannel.slug} created.`).then(() => setNewChannel({ slug: "", topic: "" })); }}>
                <label className="text-[11px] text-zinc-400">New channel<Input value={newChannel.slug} onChange={(event) => setNewChannel((value) => ({ ...value, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) }))} placeholder="eur-gbp" className="mt-1 h-8 w-40 font-mono text-xs" /></label>
                <label className="text-[11px] text-zinc-400">Topic<Input value={newChannel.topic} onChange={(event) => setNewChannel((value) => ({ ...value, topic: event.target.value.slice(0, 200) }))} className="mt-1 h-8 w-72 text-xs" /></label>
                <Button size="sm" type="submit" disabled={newChannel.slug.length < 2}>Create</Button>
              </form>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
