"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { normalizeUsername, usernameProblem } from "@trademind/shared/community/rules";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { useAdminApi } from "./admin-shell";
import { PermissionGrid } from "./permission-grid";

const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

/** A username box that checks, as you type, whether the name is free. */
export function AdminUsernameField({ value, onChange, forUser, onUsable }: { value: string; onChange: (value: string) => void; forUser?: string; onUsable: (usable: boolean) => void }) {
  const call = useAdminApi();
  const [state, setState] = useState<{ status: "empty" | "checking" | "ok" | "bad"; message: string }>({ status: "empty", message: "" });
  const name = normalizeUsername(value);
  useEffect(() => {
    if (!name) {
      setState({ status: "empty", message: "" });
      onUsable(false);
      return;
    }
    const rule = usernameProblem(name);
    if (rule) {
      setState({ status: "bad", message: rule });
      onUsable(false);
      return;
    }
    setState({ status: "checking", message: "Checking…" });
    onUsable(false);
    let live = true;
    const timer = setTimeout(() => {
      call<{ available: boolean; problem: string | null }>(`/api/admin/username-check?${new URLSearchParams({ name, ...(forUser ? { for: forUser } : {}) })}`)
        .then((result) => {
          if (!live) return;
          setState(result.available ? { status: "ok", message: `@${name} is available.` } : { status: "bad", message: result.problem ?? "Not available." });
          onUsable(result.available);
        })
        .catch(() => live && setState({ status: "bad", message: "Could not check this name." }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // onUsable is a setter from the parent.
  }, [name, forUser, call]);
  return (
    <label className="block text-[11px] text-zinc-300">
      Username
      <span className="mt-1 flex h-9 items-center rounded-md border border-zinc-700 bg-zinc-950/80 pl-3 pr-2 focus-within:ring-2 focus-within:ring-brand-400">
        <span className="font-mono text-sm text-zinc-500">@</span>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20))}
          className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-sm text-zinc-100 outline-none"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={state.status === "bad"}
        />
        {state.status === "checking" && <Loader2 size={14} className="animate-spin text-zinc-500" aria-hidden="true" />}
        {state.status === "ok" && <Check size={14} className="text-emerald-400" aria-hidden="true" />}
        {state.status === "bad" && <X size={14} className="text-rose-400" aria-hidden="true" />}
      </span>
      <span role="status" aria-live="polite" className={state.status === "bad" ? "mt-1 block text-rose-300" : state.status === "ok" ? "mt-1 block text-emerald-300" : "mt-1 block text-zinc-500"}>
        {state.message || "3–20 lowercase letters, numbers and underscores. They can change it later."}
      </span>
    </label>
  );
}

export function CreateAccountDialog({ canGrantPlans, canMakeStaff, onClose, onCreated }: { canGrantPlans: boolean; canMakeStaff: boolean; onClose: () => void; onCreated: (id: string, emailSent: boolean) => void }) {
  const call = useAdminApi();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [usernameOk, setUsernameOk] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [country, setCountry] = useState("");
  const [plan, setPlan] = useState<"free" | "pro" | "comp">("free");
  const [until, setUntil] = useState(in30Days());
  const [noEnd, setNoEnd] = useState(false);
  const [staff, setStaff] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function create() {
    setBusy(true);
    setError("");
    try {
      const result = await call<{ id: string; emailSent: boolean }>("/api/admin/users", {
        method: "POST",
        body: {
          email: email.trim(),
          username,
          displayName: displayName.trim() || undefined,
          country: country.trim() || undefined,
          plan: plan === "comp" ? { kind: "comp", until: noEnd ? "none" : new Date(`${until}T23:59:59Z`).toISOString() } : { kind: plan },
          staffPermissions: staff ? permissions : undefined,
        },
      });
      onCreated(result.id, result.emailSent);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The account could not be created.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] max-w-130 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Create an account</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            They get an email with a link to choose their own password (valid 7 days). Nobody else ever knows it. They accept the Terms when they first sign in.
          </DialogDescription>
        </DialogHeader>
        <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <label className="block text-[11px] text-zinc-300">
            Email
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value.slice(0, 254))} className="mt-1 h-9 text-sm" autoComplete="off" />
          </label>
          <AdminUsernameField value={username} onChange={setUsername} onUsable={setUsernameOk} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[11px] text-zinc-300">
              Display name <span className="text-zinc-500">(optional)</span>
              <Input value={displayName} onChange={(event) => setDisplayName(event.target.value.slice(0, 40))} className="mt-1 h-9 text-sm" />
            </label>
            <label className="block text-[11px] text-zinc-300">
              Country code <span className="text-zinc-500">(optional, e.g. NG)</span>
              <Input value={country} onChange={(event) => setCountry(event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2))} className="mt-1 h-9 font-mono text-sm" />
            </label>
          </div>
          <fieldset className="space-y-1.5 text-[12px] text-zinc-300">
            <legend className="mb-1 text-[11px] text-zinc-400">Plan</legend>
            {([["free", "Free"], ["pro", "Pro (until you change it)"], ["comp", "Pro, free until a date"]] as const).map(([value, label]) => (
              <label key={value} className={value !== "free" && !canGrantPlans ? "flex items-center gap-2 opacity-50" : "flex items-center gap-2"}>
                <input type="radio" name="plan" checked={plan === value} disabled={value !== "free" && !canGrantPlans} onChange={() => setPlan(value)} className="accent-brand-300" /> {label}
              </label>
            ))}
            {!canGrantPlans && <p className="text-[10px] text-zinc-500">Giving Pro needs the "Plans and trials" permission.</p>}
            {plan === "comp" && (
              <div className="ml-5 flex flex-wrap items-center gap-3">
                <input type="date" value={until} min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} disabled={noEnd} onChange={(event) => setUntil(event.target.value)} className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[12px] text-zinc-100" aria-label="Free Pro ends on" />
                <label className="flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={noEnd} onChange={(event) => setNoEnd(event.target.checked)} /> No end date</label>
              </div>
            )}
          </fieldset>
          {canMakeStaff && (
            <div className="rounded-md border border-zinc-800 p-3">
              <label className="flex items-center gap-2 text-[12px] text-zinc-200">
                <input type="checkbox" checked={staff} onChange={(event) => setStaff(event.target.checked)} /> Make this person staff
              </label>
              {staff && <div className="mt-3"><PermissionGrid value={permissions} onChange={setPermissions} /></div>}
            </div>
          )}
          {error && <p className="text-[11px] text-rose-300" role="alert">{error}</p>}
          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" size="sm" disabled={busy || !emailOk || !usernameOk || (staff && permissions.length === 0)}>{busy ? "Creating…" : "Create account"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
