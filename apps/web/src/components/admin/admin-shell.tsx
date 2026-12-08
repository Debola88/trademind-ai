"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowLeft, BarChart3, FileText, Gauge, LineChart, Mail, MessagesSquare, ServerCog, Settings2, ShieldCheck, Users } from "lucide-react";
import { ApiError, apiCall } from "@/lib/client/http";
import { Button, cn } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";

const ICONS: Record<string, typeof Gauge> = {
  overview: Gauge,
  users: Users,
  strategies: LineChart,
  trading: Activity,
  money: BarChart3,
  community: MessagesSquare,
  comms: Mail,
  system: ServerCog,
  audit: FileText,
  staff: ShieldCheck,
  settings: Settings2,
};

type Tab = { id: string; label: string; path: string };

/**
 * Calls an admin API. When the server asks for the authenticator code again
 * (a sensitive action), the shell shows the code box and retries once.
 */
type AdminCall = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;
const AdminApiContext = createContext<AdminCall>(apiCall);
export const useAdminApi = () => useContext(AdminApiContext);

function StepUpDialog({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await apiCall("/api/admin/step-up", { method: "POST", body: { code } });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code could not be checked.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-w-90">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Confirm it is you</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">Enter the code from your authenticator app. It covers sensitive actions for 10 minutes.</DialogDescription>
        </DialogHeader>
        <form className="mt-3" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
          <Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.slice(0, 40))} className="h-9 font-mono text-sm" placeholder="123456" />
          {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
          <DialogFooter className="mt-4">
            <Button variant="ghost" size="sm" type="button" onClick={onCancel} disabled={busy}>Cancel</Button>
            <Button size="sm" type="submit" disabled={busy || code.trim().length < 6}>{busy ? "Checking…" : "Confirm"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AdminShell({ email, role, tabs, children }: { email: string; role: string; tabs: Tab[]; children: ReactNode }) {
  const pathname = usePathname();
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ resolve: () => void; reject: (error: Error) => void } | null>(null);

  const askForCode = useCallback(
    () => new Promise<void>((resolve, reject) => {
      pending.current = { resolve, reject };
      setAsking(true);
    }),
    [],
  );

  const call = useCallback<AdminCall>(async (path, init) => {
    try {
      return await apiCall(path, init);
    } catch (error) {
      if (error instanceof ApiError && error.code === "STEP_UP_REQUIRED") {
        await askForCode();
        return apiCall(path, init);
      }
      throw error;
    }
  }, [askForCode]) as AdminCall;

  const isActive = (tab: Tab) => (tab.path === "/admin" ? pathname === "/admin" : pathname === tab.path || pathname.startsWith(`${tab.path}/`));

  return (
    <AdminApiContext.Provider value={call}>
      <div className="min-h-svh bg-[var(--bg)] lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <aside className="border-b border-zinc-800 bg-zinc-950/70 lg:sticky lg:top-0 lg:h-svh lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-2 px-4 py-3 lg:block">
            <div>
              <p className="text-[13px] font-semibold text-zinc-100">CorraTrade admin</p>
              <p className="truncate text-[10px] text-zinc-500" title={email}>{email} · {role === "superadmin" ? "owner" : "staff"}</p>
            </div>
            <Link href="/overview" className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 lg:mt-3">
              <ArrowLeft size={12} aria-hidden="true" /> Back to the app
            </Link>
          </div>
          <nav aria-label="Admin" className="flex gap-1 overflow-x-auto px-2 pb-2 lg:block lg:space-y-0.5 lg:overflow-visible">
            {tabs.length === 0 && <p className="px-2 text-[11px] text-zinc-500">No tabs yet. Ask the owner for access.</p>}
            {tabs.map((tab) => {
              const Icon = ICONS[tab.id] ?? Gauge;
              return (
                <Link
                  key={tab.id}
                  href={tab.path}
                  aria-current={isActive(tab) ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] transition-colors",
                    isActive(tab) ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100",
                  )}
                >
                  <Icon size={14} aria-hidden="true" /> {tab.label}
                </Link>
              );
            })}
          </nav>
        </aside>
        <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
      {asking && (
        <StepUpDialog
          onDone={() => { setAsking(false); pending.current?.resolve(); pending.current = null; }}
          onCancel={() => { setAsking(false); pending.current?.reject(new Error("Cancelled.")); pending.current = null; }}
        />
      )}
    </AdminApiContext.Provider>
  );
}

/** A page heading used across the console. */
export function AdminHeading({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-50">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[12px] leading-5 text-zinc-400">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
