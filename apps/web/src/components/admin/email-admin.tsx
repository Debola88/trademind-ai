"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiCall } from "@/lib/client/http";
import { Button, cn } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { StatusPill } from "../ui/status-pill";
import { useConfirm } from "../ui/confirm-dialog";

type TemplateSummary = { id: string; category: string; description: string; variables: Record<string, { required: boolean; description: string }> };
type Rendered = { subject: string; preheader: string; html: string; text: string };

const escape = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
/** Plain paragraphs typed by the admin become safe HTML paragraphs. */
const paragraphsToHtml = (text: string) =>
  text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
    .map((block) => `<p style="margin:0 0 12px;">${escape(block).replace(/\n/g, "<br>")}</p>`).join("");

function Preview({ rendered, mode }: { rendered: Rendered; mode: "html" | "text" }) {
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-800">
      <div className="border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px]">
        <p className="text-zinc-200"><span className="text-zinc-500">Subject </span>{rendered.subject}</p>
        {rendered.preheader && <p className="text-zinc-400"><span className="text-zinc-500">Preview text </span>{rendered.preheader}</p>}
      </div>
      {mode === "html" ? (
        <iframe title="Email preview" srcDoc={rendered.html} sandbox="" className="h-130 w-full bg-[#07080b]" />
      ) : (
        <pre className="max-h-130 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] leading-5 text-zinc-300">{rendered.text}</pre>
      )}
    </div>
  );
}

/** Admin tools: every template previewed with sample data, test sends, broadcasts and the terms notice. */
export function EmailAdmin() {
  const [confirm, confirmDialog] = useConfirm();
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [mode, setMode] = useState<"html" | "text">("html");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [broadcast, setBroadcast] = useState({ template: "product-update", title: "", preheaderText: "", bodyText: "", ctaUrl: "", ctaLabel: "" });
  const [audience, setAudience] = useState<number | null>(null);
  const [broadcastPreview, setBroadcastPreview] = useState<Rendered | null>(null);
  // Narrows the audience; it is always limited to people who opted in.
  const [segment, setSegment] = useState<{ plan: string; activeWithinDays: string; country: string }>({ plan: "", activeWithinDays: "", country: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiCall<{ templates: TemplateSummary[] }>("/api/admin/emails")
      .then((result) => {
        setTemplates(result.templates);
        setSelected(result.templates[0]?.id ?? null);
      })
      .catch((cause) => setMessage({ kind: "error", text: cause instanceof Error ? cause.message : "Could not load templates." }));
  }, []);

  const loadPreview = useCallback(async (id: string) => {
    setRendered(null);
    try {
      setRendered(await apiCall<Rendered>(`/api/admin/emails/${id}`));
    } catch (cause) {
      setMessage({ kind: "error", text: cause instanceof Error ? cause.message : "Could not render the template." });
    }
  }, []);

  useEffect(() => {
    if (selected) void loadPreview(selected);
  }, [selected, loadPreview]);

  const current = useMemo(() => templates?.find((item) => item.id === selected) ?? null, [templates, selected]);

  async function run<T>(work: () => Promise<T>, done: (result: T) => void) {
    setBusy(true);
    setMessage(null);
    try {
      done(await work());
    } catch (cause) {
      setMessage({ kind: "error", text: cause instanceof Error ? cause.message : "That did not work." });
    } finally {
      setBusy(false);
    }
  }

  const broadcastBody = (action: "preview" | "send") => ({
    template: broadcast.template,
    action,
    confirmAudience: audience,
    segment: {
      ...(segment.plan ? { plan: segment.plan } : {}),
      ...(segment.activeWithinDays ? { activeWithinDays: Number(segment.activeWithinDays) } : {}),
      ...(segment.country ? { country: segment.country } : {}),
    },
    variables: {
      title: broadcast.title,
      preheaderText: broadcast.preheaderText,
      bodyText: broadcast.bodyText,
      bodyHtml: paragraphsToHtml(broadcast.bodyText),
      ...(broadcast.ctaUrl ? { ctaUrl: broadcast.ctaUrl, ctaLabel: broadcast.ctaLabel || "Open" } : {}),
    },
  });

  const field = (key: keyof typeof broadcast, label: string, props: { textarea?: boolean; placeholder?: string } = {}) => (
    <label className="block text-[11px] text-zinc-400">
      {label}
      {props.textarea ? (
        <Textarea value={broadcast[key]} placeholder={props.placeholder} onChange={(event) => { setBroadcast((b) => ({ ...b, [key]: event.target.value })); setAudience(null); }} className="mt-1 min-h-28 text-xs" />
      ) : (
        <Input value={broadcast[key]} placeholder={props.placeholder} onChange={(event) => { setBroadcast((b) => ({ ...b, [key]: event.target.value })); setAudience(null); }} className="mt-1 h-8 text-xs" />
      )}
    </label>
  );

  return (
    <div className="text-zinc-100">
      {confirmDialog}
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">Email</h1>
            <p className="text-[12px] text-zinc-400">Templates live in email-templates/ at the repo root. Run npm run email:check after editing them.</p>
          </div>
          <Link href="/overview" className="secondary-button">Back to the app</Link>
        </header>

        {message && (
          <p role="status" className={cn("rounded-md border px-3 py-2 text-[11px]", message.kind === "ok" ? "border-emerald-400/25 text-emerald-200" : "border-rose-400/25 text-rose-200")}>
            {message.text}
          </p>
        )}

        <section className="panel">
          <h2 className="text-[13px] font-medium">Templates</h2>
          <div className="mt-3 grid gap-4 lg:grid-cols-[16rem_1fr]">
            <ul className="space-y-0.5">
              {templates?.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(item.id)}
                    className={cn("flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[11px]", selected === item.id ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-900")}
                  >
                    <span className="font-mono">{item.id}</span>
                    <StatusPill tone={item.category === "transactional" ? "neutral" : "info"} dot={false}>{item.category.replace("_", " ")}</StatusPill>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0 space-y-3">
              {current && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-zinc-400">{current.description}</p>
                  <div className="flex gap-2">
                    <div className="flex rounded border border-zinc-700 p-0.5" role="group" aria-label="Preview format">
                      {(["html", "text"] as const).map((item) => (
                        <button key={item} type="button" onClick={() => setMode(item)} aria-pressed={mode === item} className={cn("rounded px-2 py-0.5 text-[11px]", mode === item ? "bg-zinc-800 text-zinc-100" : "text-zinc-400")}>
                          {item === "html" ? "HTML" : "Plain text"}
                        </button>
                      ))}
                    </div>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => apiCall<{ message: string }>(`/api/admin/emails/${current.id}`, { method: "POST" }), (result) => setMessage({ kind: "ok", text: result.message }))}>
                      Send test to me
                    </Button>
                  </div>
                </div>
              )}
              {rendered ? <Preview rendered={rendered} mode={mode} /> : <div className="h-130 animate-pulse rounded-lg bg-zinc-900/60" />}
              {current && (
                <details className="rounded-md border border-zinc-800 p-2.5 text-[11px]">
                  <summary className="cursor-pointer text-zinc-400">Variables this template receives</summary>
                  <ul className="mt-2 space-y-1">
                    {Object.entries(current.variables).map(([name, spec]) => (
                      <li key={name}><code className="font-mono text-brand-200">{`{{${name}}}`}</code>{spec.required ? "" : " (optional)"} <span className="text-zinc-500">· {spec.description}</span></li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </section>

        <section className="panel">
          <h2 className="text-[13px] font-medium">Broadcast</h2>
          <p className="mt-1 text-[11px] text-zinc-400">Sent only to people who opted in to the category and have not unsubscribed or bounced.</p>
          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
            <div className="space-y-3">
              <label className="block text-[11px] text-zinc-400">
                Kind
                <select value={broadcast.template} onChange={(event) => { setBroadcast((b) => ({ ...b, template: event.target.value })); setAudience(null); }} className="mt-1 h-8 w-full rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100">
                  <option value="product-update">Product update (product updates opt-in)</option>
                  <option value="marketing">Offer (marketing opt-in)</option>
                </select>
              </label>
              <fieldset className="grid grid-cols-3 gap-2 text-[11px] text-zinc-400">
                <legend className="mb-1">Send to (always only people who opted in)</legend>
                <select value={segment.plan} onChange={(event) => { setSegment((value) => ({ ...value, plan: event.target.value })); setAudience(null); }} className="h-8 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100" aria-label="Plan">
                  <option value="">Any plan</option><option value="pro">Pro (incl. free Pro, trials)</option><option value="free">Free only</option>
                </select>
                <select value={segment.activeWithinDays} onChange={(event) => { setSegment((value) => ({ ...value, activeWithinDays: event.target.value })); setAudience(null); }} className="h-8 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100" aria-label="Last seen">
                  <option value="">Any time</option><option value="7">Seen in 7 days</option><option value="30">Seen in 30 days</option><option value="90">Seen in 90 days</option>
                </select>
                <input value={segment.country} onChange={(event) => { setSegment((value) => ({ ...value, country: event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) })); setAudience(null); }} placeholder="Country (NG)" className="h-8 rounded-md border border-zinc-700 bg-zinc-950/80 px-2 font-mono text-xs text-zinc-100" aria-label="Country code" />
              </fieldset>
              {field("title", "Headline")}
              {field("preheaderText", "Inbox preview line", { placeholder: "Optional" })}
              {field("bodyText", "Message", { textarea: true, placeholder: "Blank lines start new paragraphs." })}
              {field("ctaUrl", "Button link", { placeholder: "Optional, e.g. /strategies/new" })}
              {field("ctaLabel", "Button label", { placeholder: "Open" })}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={busy || !broadcast.title || !broadcast.bodyText} onClick={() => void run(() => apiCall<{ audience: number; preview: Rendered }>("/api/admin/broadcast", { method: "POST", body: broadcastBody("preview") }), (result) => { setAudience(result.audience); setBroadcastPreview(result.preview); })}>
                  Preview and count
                </Button>
                <Button size="sm" disabled={busy || audience === null || audience === 0} onClick={async () => {
                  if (!(await confirm({ title: `Send this to ${audience} people?`, body: "Emails start going out on the next email run. This cannot be undone.", confirmLabel: "Send" }))) return;
                  void run(() => apiCall<{ queued: number }>("/api/admin/broadcast", { method: "POST", body: broadcastBody("send") }), (result) => {
                    setMessage({ kind: "ok", text: `Queued for ${result.queued} people. Emails go out on the next email runs.` });
                    setAudience(null);
                  });
                }}>
                  {audience === null ? "Send" : `Send to ${audience}`}
                </Button>
              </div>
            </div>
            <div className="min-w-0">{broadcastPreview ? <Preview rendered={broadcastPreview} mode="html" /> : <p className="text-[11px] text-zinc-500">The preview appears here.</p>}</div>
          </div>
        </section>

        <section className="panel">
          <h2 className="text-[13px] font-medium">Terms change notice</h2>
          <p className="mt-1 text-[11px] leading-5 text-zinc-400">
            After raising TERMS_VERSION or PRIVACY_VERSION and adding a change note in packages/shared/src/brand.mjs, email every active user. Signed-in users are asked to accept either way.
          </p>
          <Button size="sm" variant="secondary" className="mt-3" disabled={busy} onClick={async () => {
            if (!(await confirm({ title: "Email every active user about the terms change?", body: "Everyone receives it, whatever their email preferences: it is a legal notice.", confirmLabel: "Send the notice" }))) return;
            void run(() => apiCall<{ queued: number }>("/api/admin/broadcast", { method: "POST", body: { action: "terms-notice" } }), (result) => setMessage({ kind: "ok", text: `Queued ${result.queued} terms notices.` }));
          }}>
            Email the terms notice
          </Button>
        </section>
      </div>
    </div>
  );
}
