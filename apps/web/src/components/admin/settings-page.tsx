"use client";

import { useCallback, useEffect, useState } from "react";
import {
  EDITABLE_LIMITS,
  EDITABLE_SWITCHES,
  validateLimitOverrides,
  type EditableLimitKey,
  type EditableSwitchKey,
  type LimitOverrides,
  type PlanLimits,
} from "@trademind/shared/tester/entitlements";
import { Button } from "../ui/button";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { dateTime, Section } from "./admin-format";

type Plans = { free: PlanLimits; pro: PlanLimits };
type Settings = { defaults: Plans; overrides: LimitOverrides; inForce: Plans; updatedAt: string | null; updatedBy: string | null };
// What is typed in each box ("" means unlimited, where allowed), and each switch.
type Draft = Record<"free" | "pro", Record<EditableLimitKey, string> & Record<EditableSwitchKey, boolean>>;

const PLANS = ["free", "pro"] as const;

function draftFrom(plans: Plans): Draft {
  const one = (limits: PlanLimits) =>
    ({
      ...Object.fromEntries(EDITABLE_LIMITS.map((rule) => [rule.key, limits[rule.key] === null ? "" : String(limits[rule.key])])),
      ...Object.fromEntries(EDITABLE_SWITCHES.map((toggle) => [toggle.key, Boolean(limits[toggle.key])])),
    }) as Draft["free"];
  return { free: one(plans.free), pro: one(plans.pro) };
}

function toInput(draft: Draft) {
  return Object.fromEntries(
    PLANS.map((plan) => [
      plan,
      {
        ...Object.fromEntries(EDITABLE_LIMITS.map((rule) => [rule.key, draft[plan][rule.key].trim() === "" ? null : Number(draft[plan][rule.key])])),
        ...Object.fromEntries(EDITABLE_SWITCHES.map((toggle) => [toggle.key, draft[plan][toggle.key]])),
      },
    ]),
  );
}

/** Owner only: change how much each plan may do. Takes effect within a minute for everyone. */
export function SettingsAdminPage() {
  const call = useAdminApi();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    call<Settings>("/api/admin/settings").then((value) => { setSettings(value); setDraft(draftFrom(value.inForce)); }, (cause) => setMessage({ kind: "error", text: cause instanceof Error ? cause.message : "Settings could not be loaded." }));
  }, [call]);
  useEffect(load, [load]);

  const check = draft ? validateLimitOverrides(toInput(draft)) : null;

  async function save() {
    if (!draft) return;
    setBusy(true);
    setMessage(null);
    try {
      const value = await call<Settings>("/api/admin/settings", { method: "POST", body: toInput(draft) });
      setSettings(value);
      setDraft(draftFrom(value.inForce));
      setMessage({ kind: "ok", text: "Saved. Everyone gets the new limits and features within a minute. Existing strategies and tests are kept even if they are now over a lowered limit; only new ones are refused." });
    } catch (cause) {
      setMessage({ kind: "error", text: cause instanceof Error ? cause.message : "Settings could not be saved." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <AdminHeading title="Settings" description="How much each plan may do. Only you (the owner) can change this; every change is in the audit log with the old and new values." />
      {message && <p className={`rounded-md border px-3 py-2 text-[12px] ${message.kind === "ok" ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-200" : "border-rose-500/40 bg-rose-950/20 text-rose-200"}`} role="status">{message.text}</p>}
      {settings && draft && (
        <Section title="Plan limits and features">
          <div className="overflow-x-auto">
            <table className="w-full min-w-140 text-left text-[12px]">
              <thead className="text-[10px] text-zinc-500">
                <tr><th className="py-1 font-medium">Limit</th>{PLANS.map((plan) => <th key={plan} className="py-1 font-medium">{settings.defaults[plan].label} <span className="text-zinc-600">(default)</span></th>)}</tr>
              </thead>
              <tbody className="divide-y divide-zinc-900">
                {EDITABLE_LIMITS.map((rule) => (
                  <tr key={rule.key}>
                    <td className="py-2 text-zinc-300">{rule.label}<span className="block text-[10px] text-zinc-500">{rule.min}–{rule.max}{rule.nullable ? ", or empty for unlimited" : ""}</span></td>
                    {PLANS.map((plan) => {
                      const fallback = settings.defaults[plan][rule.key];
                      const changed = draft[plan][rule.key] !== (fallback === null ? "" : String(fallback));
                      return (
                        <td key={plan} className="py-2">
                          <input
                            inputMode="numeric"
                            value={draft[plan][rule.key]}
                            onChange={(event) => setDraft((value) => value && { ...value, [plan]: { ...value[plan], [rule.key]: event.target.value.replace(/[^0-9]/g, "").slice(0, 6) } })}
                            placeholder={rule.nullable ? "unlimited" : ""}
                            className={`h-8 w-24 rounded-md border bg-zinc-950 px-2 font-mono text-xs text-zinc-100 ${changed ? "border-brand-300/60" : "border-zinc-700"}`}
                            aria-label={`${settings.defaults[plan].label}: ${rule.label}`}
                          />
                          <span className="ml-2 text-[10px] text-zinc-500">default {fallback ?? "unlimited"}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {EDITABLE_SWITCHES.map((toggle) => (
                  <tr key={toggle.key}>
                    <td className="py-2 text-zinc-300">{toggle.label}<span className="block max-w-72 text-[10px] leading-4 text-zinc-500">{toggle.note}</span></td>
                    {PLANS.map((plan) => {
                      const fallback = settings.defaults[plan][toggle.key];
                      const on = draft[plan][toggle.key];
                      return (
                        <td key={plan} className="py-2">
                          <label className="inline-flex cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={(event) => setDraft((value) => value && { ...value, [plan]: { ...value[plan], [toggle.key]: event.target.checked } })}
                              className="h-4 w-4 accent-brand-300"
                              aria-label={`${settings.defaults[plan].label}: ${toggle.label}`}
                            />
                            <span className={`text-[12px] ${on !== fallback ? "text-brand-200" : "text-zinc-200"}`}>{on ? "On" : "Off"}</span>
                          </label>
                          <span className="ml-2 text-[10px] text-zinc-500">default {fallback ? "on" : "off"}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {check && !check.ok && <p className="mt-2 text-[11px] text-rose-300">{check.error}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void save()} disabled={busy || !check?.ok}>{busy ? "Saving…" : "Save"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(draftFrom(settings.defaults))} disabled={busy}>Fill in the defaults</Button>
            <span className="text-[11px] text-zinc-500">{settings.updatedAt ? `Last changed ${dateTime(settings.updatedAt)} by ${settings.updatedBy ?? "?"}.` : "Using the built-in defaults."}</span>
          </div>
          <p className="mt-3 text-[11px] text-zinc-500">Markets and chart timeframes per plan stay as built. Prices are set in Stripe and Paystack, which show them at checkout. Change them there so what people see and what they pay always match.</p>
        </Section>
      )}
    </div>
  );
}
