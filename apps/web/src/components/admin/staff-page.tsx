"use client";

import { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { ADMIN_TABS, visibleTabs } from "@trademind/shared/permissions";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { useConfirm } from "../ui/confirm-dialog";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { ago, Pill } from "./admin-format";
import { PermissionGrid, type Preset } from "./permission-grid";

type Staff = { id: string; email: string; username: string | null; role: string; lastSeenAt: string | null; twoFactor: boolean; permissions: string[] };

function AccessDialog({ person, presets, onSavePreset, onClose, onSaved }: { person: Staff | null; presets: Preset[]; onSavePreset: (label: string, permissions: string[]) => Promise<void>; onClose: () => void; onSaved: () => void }) {
  const call = useAdminApi();
  const [email, setEmail] = useState(person?.email ?? "");
  const [permissions, setPermissions] = useState<string[]>(person?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = visibleTabs({ role: "staff", permissions });
  async function save() {
    setBusy(true);
    setError("");
    try {
      await call("/api/admin/staff", { method: "POST", body: { action: "set", ...(person ? { id: person.id } : { email: email.trim() }), permissions } });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Access could not be saved.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] max-w-140 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{person ? `Access for ${person.email}` : "Give someone staff access"}</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Tick the tabs they may open and what they may do there. Changes apply on their next click, without signing out. They need two-step sign-in turned on to use the console.
          </DialogDescription>
        </DialogHeader>
        {!person && (
          <label className="mt-4 block text-[11px] text-zinc-300">
            Their account email
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value.slice(0, 254))} className="mt-1 h-9 text-sm" placeholder="They need an account first (Users → Create account)" />
          </label>
        )}
        <div className="mt-4"><PermissionGrid value={permissions} onChange={setPermissions} presets={presets} /></div>
        {permissions.length > 0 && (
          <button type="button" className="mt-2 text-[11px] text-brand-300 hover:underline" onClick={async () => {
            const label = window.prompt("Name this preset (for example \"Weekend support\"):");
            if (!label?.trim()) return;
            try {
              await onSavePreset(label.trim(), permissions);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "The preset could not be saved.");
            }
          }}>Save these boxes as a preset</button>
        )}
        <p className="mt-3 text-[11px] text-zinc-400">
          Their sidebar: {preview.length ? preview.map((tab) => tab.label).join(" · ") : <span className="text-zinc-500">nothing yet</span>}
        </p>
        {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void save()} disabled={busy || permissions.length === 0 || (!person && !email.includes("@"))}>{busy ? "Saving…" : "Save access"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StaffPage() {
  const call = useAdminApi();
  const [confirm, confirmDialog] = useConfirm();
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [customPresets, setCustomPresets] = useState(false);
  const load = useCallback(() => {
    call<{ staff: Staff[]; presets: Preset[]; customPresets: boolean }>("/api/admin/staff").then((result) => {
      setStaff(result.staff);
      setPresets(result.presets);
      setCustomPresets(result.customPresets);
    }, (cause) => setError(cause instanceof Error ? cause.message : "Staff could not be loaded."));
  }, [call]);

  /** Saves the whole preset list (null: back to the built-in ones). */
  const savePresets = async (next: Array<{ label: string; permissions: readonly string[] }> | null) => {
    const result = await call<{ presets: Preset[] }>("/api/admin/staff", { method: "POST", body: { action: "presets", presets: next } });
    setPresets(result.presets);
    setCustomPresets(next !== null);
  };
  useEffect(load, [load]);

  const tabsOf = (person: Staff) => (person.role === "superadmin" ? "Everything" : ADMIN_TABS.filter((tab) => person.permissions.includes(tab.view)).map((tab) => tab.label).join(", ") || "No tabs");

  return (
    <div>
      {confirmDialog}
      <AdminHeading
        title="Staff"
        description="Who can use the admin console and which tabs each person sees. Only you (the owner) can change this, and every change asks for your authenticator code and is recorded in the audit log."
        actions={<Button size="sm" onClick={() => setEditing("new")}><UserPlus size={13} aria-hidden="true" /> Give access</Button>}
      />
      {error && <p className="mb-2 text-[12px] text-rose-300" role="alert">{error}</p>}
      {!staff && !error && <div className="h-32 animate-pulse rounded-xl bg-zinc-900/50" />}
      {staff && (
        <ul className="divide-y divide-zinc-900 rounded-xl border border-zinc-800">
          {staff.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13px] text-zinc-100">{person.email}{person.username && <span className="ml-2 font-mono text-[11px] text-zinc-500">@{person.username}</span>} {person.role === "superadmin" && <Pill tone="brand">owner</Pill>}</p>
                <p className="text-[11px] text-zinc-400">{tabsOf(person)}</p>
                <p className="text-[10px] text-zinc-500">Last seen {ago(person.lastSeenAt)} · {person.twoFactor ? "two-step sign-in on" : <span className="text-amber-300">two-step sign-in OFF: cannot open the console yet</span>}</p>
              </div>
              {person.role !== "superadmin" && (
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(person)}>Change access</Button>
                  <Button size="sm" variant="ghost" className="text-rose-200" onClick={async () => {
                    if (!(await confirm({ title: `Remove ${person.email}'s access?`, body: "They keep a normal account but lose every admin tab at once.", confirmLabel: "Remove access", tone: "danger" }))) return;
                    call("/api/admin/staff", { method: "POST", body: { action: "remove", id: person.id } }).then(load, (cause) => setError(cause instanceof Error ? cause.message : "Access could not be removed."));
                  }}>Remove</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {staff && (
        <section className="mt-6 rounded-xl border border-zinc-800 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-zinc-100">Presets</h2>
            {customPresets && <button type="button" className="text-[11px] text-zinc-400 hover:underline" onClick={async () => { if (await confirm({ title: "Go back to the built-in presets?", body: "Your own presets are removed. Nobody's access changes.", confirmLabel: "Use the built-in presets" })) void savePresets(null).catch((cause) => setError(cause instanceof Error ? cause.message : "Not saved.")); }}>Back to the built-in presets</button>}
          </div>
          <p className="mt-1 text-[11px] text-zinc-400">Quick starting points when giving access. Changing a preset never changes anyone's access. Add one with &quot;Save these boxes as a preset&quot; when giving access.</p>
          <ul className="mt-3 space-y-1.5 text-[12px]">
            {presets.map((preset) => (
              <li key={preset.id} className="flex items-center justify-between gap-3">
                <span><span className="text-zinc-100">{preset.label}</span> <span className="text-zinc-500">· {visibleTabs({ role: "staff", permissions: [...preset.permissions] }).map((tab) => tab.label).join(", ")} · {preset.permissions.length} boxes</span></span>
                <button type="button" className="shrink-0 text-[11px] text-rose-200 hover:underline" onClick={async () => {
                  if (!(await confirm({ title: `Delete the "${preset.label}" preset?`, body: "Nobody's access changes.", confirmLabel: "Delete", tone: "danger" }))) return;
                  void savePresets(presets.filter((item) => item.id !== preset.id)).catch((cause) => setError(cause instanceof Error ? cause.message : "Not saved."));
                }}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && (
        <AccessDialog
          person={editing === "new" ? null : editing}
          presets={presets}
          onSavePreset={(label, permissions) => savePresets([...presets, { label, permissions }])}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}
