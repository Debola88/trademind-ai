"use client";

import { useCallback, useEffect, useState } from "react";
import { apiCall } from "@/lib/client/http";
import { Switch } from "../ui/switch";
import { PanelTitle } from "../pages/shared";

type Preference = { id: string; label: string; description: string; inApp: boolean; email: boolean; emailLocked: boolean };
type Settings = { preferences: Preference[]; analytics: boolean };

/**
 * Settings → Notifications: per category, in the app and by email. Email
 * switches record consent; account and security email cannot be turned off.
 */
export function NotificationsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSettings(await apiCall<Settings>("/api/account/notifications"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notification settings could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(key: string, body: Record<string, unknown>) {
    setSaving(key);
    setError("");
    try {
      setSettings(await apiCall<Settings>("/api/account/notifications", { method: "POST", body }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="panel" id="notifications" aria-labelledby="notifications-title">
      <PanelTitle title="Notifications" subtitle="What reaches you in the app and by email" />
      {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
      {!settings && !error && <div className="mt-3 h-32 animate-pulse rounded-md bg-zinc-800/40" aria-label="Loading" />}
      {settings && (
        <>
          <table className="mt-3 w-full min-w-0 border-collapse">
            <thead>
              <tr>
                <th className="border-0 bg-transparent px-0 py-1.5 text-left text-[10px] font-medium normal-case tracking-normal text-zinc-500">Category</th>
                <th className="w-16 border-0 bg-transparent px-0 py-1.5 text-center text-[10px] font-medium normal-case tracking-normal text-zinc-500">In app</th>
                <th className="w-16 border-0 bg-transparent px-0 py-1.5 text-center text-[10px] font-medium normal-case tracking-normal text-zinc-500">Email</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {settings.preferences.map((item) => (
                <tr key={item.id} className="hover:bg-transparent">
                  <td className="border-0 px-0 py-2.5 pr-3">
                    <span className="block text-[12px] text-zinc-200">{item.label}</span>
                    <span className="block text-[11px] leading-4 text-zinc-500">{item.description}</span>
                  </td>
                  <td className="border-0 px-0 text-center">
                    <Switch
                      checked={item.inApp}
                      disabled={saving !== null}
                      onCheckedChange={(checked) => void save(`${item.id}:app`, { category: item.id, inApp: checked })}
                      aria-label={`${item.label} in the app`}
                    />
                  </td>
                  <td className="border-0 px-0 text-center">
                    <Switch
                      checked={item.email}
                      disabled={saving !== null || item.emailLocked}
                      onCheckedChange={(checked) => void save(`${item.id}:email`, { category: item.id, email: checked })}
                      aria-label={`${item.label} by email`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 flex items-start justify-between gap-4 border-t border-zinc-800 pt-3">
            <span>
              <span className="block text-[12px] text-zinc-200">Help improve the assistant</span>
              <span className="block text-[11px] leading-4 text-zinc-500">
                Record which features you use (never your trades&apos; contents or messages) so a future in-app assistant can learn how you work. Off unless you turn it on.
              </span>
            </span>
            <Switch
              checked={settings.analytics}
              disabled={saving !== null}
              onCheckedChange={(checked) => void save("analytics", { analytics: checked })}
              aria-label="Help improve the assistant"
            />
          </div>
        </>
      )}
    </section>
  );
}
