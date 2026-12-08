"use client";

import { useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useAdminApi } from "./admin-shell";
import { Section } from "./admin-format";

const select = "h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100";

/** A notification in everyone's bell (or a segment's), from the team. In-app only. */
export function BellPanel() {
  const call = useAdminApi();
  const [form, setForm] = useState({ title: "", body: "", link: "", category: "product_updates", plan: "", activeWithinDays: "", country: "" });
  const [audience, setAudience] = useState<number | null>(null);
  const [sendId, setSendId] = useState(() => crypto.randomUUID());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setAudience(null);
  };
  const payload = (action: "preview" | "send") => ({
    action,
    sendId,
    confirmAudience: audience,
    title: form.title,
    body: form.body,
    link: form.link || undefined,
    category: form.category,
    segment: {
      ...(form.plan ? { plan: form.plan } : {}),
      ...(form.activeWithinDays ? { activeWithinDays: Number(form.activeWithinDays) } : {}),
      ...(form.country ? { country: form.country } : {}),
    },
  });

  async function run(action: "preview" | "send") {
    setBusy(true);
    setMessage("");
    try {
      const result = await call<{ audience?: number; sent?: number }>("/api/admin/bell", { method: "POST", body: payload(action) });
      if (action === "preview") setAudience(result.audience ?? 0);
      else {
        setMessage(`Sent to ${result.sent} people.`);
        setForm((current) => ({ ...current, title: "", body: "", link: "" }));
        setAudience(null);
        setSendId(crypto.randomUUID());
      }
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Not sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Bell notification">
      <p className="mb-3 text-[11px] text-zinc-400">Appears in the bell inside the app; no email is sent. People who turned this kind of notification off in Settings do not get it.</p>
      <div className="space-y-2">
        <Input value={form.title} onChange={(event) => change("title", event.target.value.slice(0, 160))} placeholder="Title, e.g. 15-minute charts are now on Pro" className="h-8 text-xs" aria-label="Title" />
        <textarea value={form.body} onChange={(event) => change("body", event.target.value.slice(0, 1000))} rows={2} placeholder="Optional detail" className="w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[12px] text-zinc-100" aria-label="Message" />
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <Input value={form.link} onChange={(event) => change("link", event.target.value.slice(0, 200))} placeholder="Link (optional), e.g. /tester" className="h-8 w-48 text-xs" aria-label="Link" />
          <select value={form.category} onChange={(event) => change("category", event.target.value)} className={select} aria-label="Kind">
            <option value="product_updates">Product update</option>
            <option value="marketing">Offer</option>
          </select>
          <select value={form.plan} onChange={(event) => change("plan", event.target.value)} className={select} aria-label="Plan">
            <option value="">Any plan</option><option value="pro">Pro (incl. free Pro, trials)</option><option value="free">Free only</option>
          </select>
          <select value={form.activeWithinDays} onChange={(event) => change("activeWithinDays", event.target.value)} className={select} aria-label="Last seen">
            <option value="">Any time</option><option value="7">Seen in 7 days</option><option value="30">Seen in 30 days</option><option value="90">Seen in 90 days</option>
          </select>
          <input value={form.country} onChange={(event) => change("country", event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2))} placeholder="Country (NG)" className={`${select} w-32 font-mono`} aria-label="Country code" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={busy || !form.title.trim()} onClick={() => void run("preview")}>Count who gets it</Button>
          {audience !== null && (
            <Button size="sm" disabled={busy || audience === 0} onClick={() => void run("send")}>Send to {audience} {audience === 1 ? "person" : "people"}</Button>
          )}
          {message && <span className="text-[11px] text-zinc-300" role="status">{message}</span>}
        </div>
      </div>
    </Section>
  );
}
