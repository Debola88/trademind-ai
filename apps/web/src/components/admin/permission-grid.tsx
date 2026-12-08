"use client";

import { useEffect, useState } from "react";
import { ADMIN_TABS, STAFF_PRESETS, normalizeGrant } from "@trademind/shared/permissions";
import { useAdminApi } from "./admin-shell";

export type Preset = { id: string; label: string; permissions: readonly string[] };

/**
 * Ticking which admin tabs (and which actions inside them) a staff member may
 * use. Presets fill the boxes; every box stays editable. Ticking an action
 * also ticks its tab, and unticking a tab clears its actions.
 */
export function PermissionGrid({ value, onChange, presets: given }: { value: string[]; onChange: (next: string[]) => void; presets?: Preset[] }) {
  // The owner's presets from the server; the built-in ones until they load (or if they cannot).
  const call = useAdminApi();
  const [loaded, setLoaded] = useState<Preset[] | null>(null);
  useEffect(() => {
    if (given) return;
    call<{ presets: Preset[] }>("/api/admin/staff").then((result) => setLoaded(result.presets), () => {});
  }, [call, given]);
  const presets = given ?? loaded ?? STAFF_PRESETS;
  const has = (permission: string) => value.includes(permission);
  const apply = (next: string[]) => {
    const grant = normalizeGrant(next);
    onChange(grant.ok ? grant.permissions : next);
  };
  const toggle = (permission: string, on: boolean, tabView: string, actions: string[]) => {
    if (permission === tabView && !on) return apply(value.filter((item) => item !== tabView && !actions.includes(item)));
    apply(on ? [...value, permission] : value.filter((item) => item !== permission));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-zinc-400">Start from:</span>
        {presets.map((preset) => (
          <button key={preset.id} type="button" onClick={() => apply([...preset.permissions])} className="rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100">
            {preset.label}
          </button>
        ))}
        <button type="button" onClick={() => onChange([])} className="rounded-full px-2 py-0.5 text-zinc-500 hover:text-zinc-200">Clear</button>
      </div>
      <table className="w-full text-left text-[12px]">
        <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
          <tr><th className="py-1 font-medium">Tab</th><th className="py-1 font-medium">Can open</th><th className="py-1 font-medium">Can also</th></tr>
        </thead>
        <tbody className="divide-y divide-zinc-900">
          {ADMIN_TABS.filter((tab) => !tab.superadminOnly).map((tab) => {
            const actionIds = tab.actions.map((action) => action.id);
            return (
              <tr key={tab.id} className="align-top">
                <td className="py-1.5 pr-2 text-zinc-200">{tab.label}</td>
                <td className="py-1.5 pr-2">
                  <input type="checkbox" checked={has(tab.view)} onChange={(event) => toggle(tab.view, event.target.checked, tab.view, actionIds)} aria-label={`Can open ${tab.label}`} />
                </td>
                <td className="py-1.5">
                  {tab.actions.length === 0 ? (
                    <span className="text-zinc-600">—</span>
                  ) : (
                    <div className="space-y-1">
                      {tab.actions.map((action) => (
                        <label key={action.id} className="flex items-start gap-1.5 text-zinc-300" title={action.help}>
                          <input type="checkbox" className="mt-0.5 shrink-0" checked={has(action.id)} onChange={(event) => toggle(action.id, event.target.checked, tab.view, actionIds)} />
                          <span>{action.label}<span className="block text-[10px] text-zinc-500">{action.help}</span></span>
                        </label>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] text-zinc-500">The Staff tab, settings, deleting accounts and pausing all broker trading always stay with the owner.</p>
    </div>
  );
}
