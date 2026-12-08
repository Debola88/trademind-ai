import type { Metadata } from "next";
import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, Moon, PauseCircle, XCircle } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { publicStatus, type ComponentState } from "@trademind/api/lib/status";
import { SiteFooter } from "@/components/marketing/site-footer";

export const metadata: Metadata = { title: "Status", description: `Whether ${BRAND_NAME} is working right now.` };
export const dynamic = "force-dynamic";

const STATE: Record<ComponentState, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  operational: { label: "Working", tone: "text-emerald-300", Icon: CheckCircle2 },
  closed: { label: "Market closed", tone: "text-zinc-400", Icon: Moon },
  paused: { label: "Paused", tone: "text-amber-300", Icon: PauseCircle },
  degraded: { label: "Slow or partly working", tone: "text-amber-300", Icon: AlertTriangle },
  down: { label: "Not working", tone: "text-rose-300", Icon: XCircle },
};

const OVERALL = {
  operational: { text: "Everything is working", tone: "border-emerald-500/30 bg-emerald-950/20 text-emerald-100" },
  degraded: { text: "Some things are not working fully", tone: "border-amber-500/40 bg-amber-950/20 text-amber-100" },
  down: { text: "Part of the service is down", tone: "border-rose-500/40 bg-rose-950/20 text-rose-100" },
} as const;

async function load() {
  try {
    return await publicStatus();
  } catch {
    return null;
  }
}

export default async function StatusPage() {
  const status = await load();
  return (
    <main className="min-h-svh bg-[#07080b] px-5 text-zinc-200">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between py-6">
          <Link href="/" className="flex items-center gap-3 text-lg font-semibold tracking-tight text-zinc-100">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-brand-200/10 bg-zinc-800/80 text-brand-300">
              <Activity size={20} />
            </span>
            {BRAND_NAME}
          </Link>
          <Link href="/login" className="text-sm text-zinc-300 hover:text-white">Sign in</Link>
        </header>
        <h1 className="mt-6 text-3xl font-semibold tracking-[-0.03em] text-zinc-100">Status</h1>
        {!status ? (
          <p className={`mt-6 rounded-xl border px-4 py-3 text-sm ${OVERALL.down.tone}`}>Our database cannot be reached right now, so the app is not working. We are working on it.</p>
        ) : (
          <>
            <p className={`mt-6 rounded-xl border px-4 py-3 text-sm font-medium ${OVERALL[status.overall].tone}`}>{OVERALL[status.overall].text}</p>
            {status.notices.length > 0 && (
              <ul className="mt-4 space-y-2">
                {status.notices.map((notice) => (
                  <li key={notice.since + notice.body} className="rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3 text-sm text-zinc-200">{notice.body}</li>
                ))}
              </ul>
            )}
            <ul className="mt-6 divide-y divide-zinc-800 rounded-xl border border-zinc-800">
              {status.components.map((component) => {
                const { label, tone, Icon } = STATE[component.state];
                return (
                  <li key={component.id} className="flex items-start justify-between gap-4 px-4 py-3">
                    <span>
                      <span className="block text-sm text-zinc-100">{component.name}</span>
                      <span className="block text-xs leading-5 text-zinc-400">{component.note}</span>
                    </span>
                    <span className={`flex shrink-0 items-center gap-1.5 text-xs ${tone}`}><Icon size={14} aria-hidden="true" /> {label}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-zinc-500">Checked {new Date(status.checkedAt).toUTCString()}. This page refreshes its checks every minute.</p>
          </>
        )}
        <SiteFooter />
      </div>
    </main>
  );
}
