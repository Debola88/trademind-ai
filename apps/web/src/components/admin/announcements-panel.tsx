"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useAdminApi } from "./admin-shell";
import { dateTime, Pill, Section } from "./admin-format";

type Announcement = { id: string; body: string; tone: "info" | "warning"; audience: string; link: string | null; startsAt: string; endsAt: string };

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 16);

/** The banner shown across the app: write one, see what is showing, end it early. */
export function AnnouncementsPanel({ canSend }: { canSend: boolean }) {
  const call = useAdminApi();
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [form, setForm] = useState({ body: "", tone: "info", audience: "all", link: "", endsAt: inDays(7) });
  const [message, setMessage] = useState("");
  const load = useCallback(() => {
    call<{ announcements: Announcement[] }>("/api/admin/announcements").then((result) => setItems(result.announcements), (cause) => setMessage(cause instanceof Error ? cause.message : "Announcements could not be loaded."));
  }, [call]);
  useEffect(load, [load]);
  const live = (item: Announcement) => Date.parse(item.startsAt) <= Date.now() && Date.parse(item.endsAt) > Date.now();

  return (
    <Section title="Announcement banner">
      <p className="mb-3 text-[11px] text-zinc-400">A short message shown at the top of every page of the app until it ends or the person dismisses it.</p>
      {canSend && (
        <form className="mb-4 space-y-2" onSubmit={(event) => {
          event.preventDefault();
          call("/api/admin/announcements", { method: "POST", body: { ...form, link: form.link || undefined, endsAt: new Date(form.endsAt).toISOString() } })
            .then(() => { setMessage("The announcement is showing."); setForm((value) => ({ ...value, body: "", link: "" })); load(); }, (cause) => setMessage(cause instanceof Error ? cause.message : "Not saved."));
        }}>
          <textarea value={form.body} onChange={(event) => setForm((value) => ({ ...value, body: event.target.value.slice(0, 300) }))} rows={2} placeholder="e.g. Broker trading is paused while OANDA has an outage." className="w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[12px] text-zinc-100" aria-label="Announcement text" />
          <div className="flex flex-wrap items-end gap-2 text-[11px] text-zinc-400">
            <label>Style<select value={form.tone} onChange={(event) => setForm((value) => ({ ...value, tone: event.target.value }))} className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100"><option value="info">Information</option><option value="warning">Warning</option></select></label>
            <label>Who sees it<select value={form.audience} onChange={(event) => setForm((value) => ({ ...value, audience: event.target.value }))} className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100"><option value="all">Everyone</option><option value="free">Free users</option><option value="pro">Pro users</option></select></label>
            <label>Link (optional)<Input value={form.link} onChange={(event) => setForm((value) => ({ ...value, link: event.target.value.slice(0, 200) }))} placeholder="/billing" className="mt-1 h-8 w-36 text-xs" /></label>
            <label>Show until<input type="datetime-local" value={form.endsAt} onChange={(event) => setForm((value) => ({ ...value, endsAt: event.target.value }))} className="mt-1 block h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100" /></label>
            <Button size="sm" type="submit" disabled={!form.body.trim()}>Show it</Button>
          </div>
        </form>
      )}
      {message && <p className="mb-2 text-[11px] text-zinc-300" role="status">{message}</p>}
      <ul className="space-y-1.5 text-[12px]">
        {items?.length === 0 && <li className="text-zinc-500">No announcements yet.</li>}
        {items?.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3">
            <span><Pill tone={live(item) ? "green" : "zinc"}>{live(item) ? "showing" : "ended"}</Pill> <span className="text-zinc-200">{item.body}</span> <span className="text-zinc-500">· {item.audience} · until {dateTime(item.endsAt)}</span></span>
            {canSend && live(item) && <button type="button" onClick={() => call("/api/admin/announcements", { method: "POST", body: { action: "end", id: item.id } }).then(load, () => {})} className="shrink-0 text-[11px] text-zinc-400 hover:underline">End now</button>}
          </li>
        ))}
      </ul>
    </Section>
  );
}
