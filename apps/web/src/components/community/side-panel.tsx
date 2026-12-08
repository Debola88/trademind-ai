"use client";

import { useCallback, useEffect, useState } from "react";
import { communityApi, type Person, type Report } from "@/lib/client/community-api";
import { Button } from "../ui/button";
import { useConfirm } from "../ui/confirm-dialog";
import { PresenceDot, presenceLabel } from "./presence";

/** The right-hand column: requests, connections and (for moderators) open reports. */
export function SidePanel({ isModerator, onOpenProfile }: { isModerator: boolean; onOpenProfile: (username: string) => void }) {
  const [confirm, confirmDialog] = useConfirm();
  const [people, setPeople] = useState<{ connected: Person[]; incoming: Person[]; outgoing: Person[] } | null>(null);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPeople(await communityApi.people().catch(() => null));
    if (isModerator) setReports((await communityApi.reports().catch(() => ({ reports: [] }))).reports);
  }, [isModerator]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function respond(username: string, action: "accept" | "decline") {
    setBusy(username);
    await communityApi.person(username, action).catch(() => {});
    setBusy(null);
    void load();
  }

  async function decide(report: Report, action: "dismiss" | "delete" | "timeout" | "ban") {
    if (action === "ban" && !(await confirm({ title: `Ban @${report.reported} from posting?`, body: "They can still read the community, but cannot post or message anyone. The ban is recorded.", confirmLabel: "Ban", tone: "danger" }))) return;
    setBusy(report.id);
    await communityApi.moderate({ reportId: report.id, action, hours: action === "timeout" ? 24 : undefined }).catch(() => {});
    setBusy(null);
    void load();
  }

  const name = (person: Person) => (
    <button type="button" onClick={() => onOpenProfile(person.username)} className="min-w-0 truncate text-left text-[12px] text-zinc-200 hover:underline">
      {person.displayName ?? person.username} <span className="font-mono text-[10px] text-zinc-500">@{person.username}</span>
    </button>
  );

  return (
    <aside className="space-y-5 p-3" aria-label="People">
      {confirmDialog}
      {people && people.incoming.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500">Requests</h3>
          <ul className="space-y-1.5">
            {people.incoming.map((person) => (
              // The name gets the full width (the column is narrow); the answers go underneath.
              <li key={person.username} className="space-y-1">
                <div className="flex min-w-0">{name(person)}</div>
                <span className="flex gap-1">
                  <Button size="sm" className="h-7 px-2 text-[11px]" disabled={busy === person.username} onClick={() => void respond(person.username, "accept")}>Accept</Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" disabled={busy === person.username} onClick={() => void respond(person.username, "decline")}>Decline</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500">Connections</h3>
        {!people ? (
          <div className="h-10 animate-pulse rounded bg-zinc-900" />
        ) : people.connected.length === 0 ? (
          <p className="text-[11px] leading-5 text-zinc-500">Use the + (new message) button to find a trader by username, or open anyone&apos;s name in a channel. Once they accept, you can message each other.</p>
        ) : (
          <ul className="space-y-1">
            {people.connected.map((person) => (
              <li key={person.username} className="flex items-center gap-2">
                <PresenceDot presence={person.presence} />
                <span className="min-w-0 flex-1">{name(person)}</span>
                <span className="shrink-0 text-[10px] text-zinc-500">{presenceLabel(person.presence)?.replace("Last seen ", "")}</span>
              </li>
            ))}
          </ul>
        )}
        {people && people.outgoing.length > 0 && <p className="mt-2 text-[10px] text-zinc-500">{people.outgoing.length} request{people.outgoing.length === 1 ? "" : "s"} waiting</p>}
      </section>
      {isModerator && (
        <section>
          <h3 className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500">Reports {reports?.length ? `(${reports.length})` : ""}</h3>
          {reports?.length === 0 && <p className="text-[11px] text-zinc-500">No open reports.</p>}
          <ul className="space-y-2">
            {reports?.map((report) => (
              <li key={report.id} className="rounded-md border border-zinc-800 p-2 text-[11px]">
                <p className="text-zinc-400"><span className="text-zinc-200">@{report.reported}</span> · {report.reason.replace("_", " ")} · by @{report.reporter}</p>
                {!report.messageId && <p className="mt-1 text-[10px] uppercase tracking-wide text-zinc-500">Report about the trader</p>}
                {report.body && <p className="mt-1 line-clamp-3 text-zinc-300">{report.body}</p>}
                {report.detail && <p className="mt-1 text-zinc-500">“{report.detail}”</p>}
                <div className="mt-2 flex flex-wrap gap-1">
                  {(["dismiss", "delete", "timeout", "ban"] as const).filter((action) => action !== "delete" || report.messageId).map((action) => (
                    <button key={action} type="button" disabled={busy === report.id} onClick={() => void decide(report, action)} className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-zinc-500">
                      {action === "timeout" ? "Mute 24h" : action[0].toUpperCase() + action.slice(1)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
