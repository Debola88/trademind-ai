"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { apiCall } from "@/lib/client/http";
import { Switch } from "../ui/switch";
import { PanelTitle } from "../pages/shared";

type Preference = { id: string; label: string; description: string; inApp: boolean; email: boolean; emailLocked: boolean; telegram: boolean | null };
type TelegramStatus = { enabled: false } | { enabled: true; included: boolean; linked: { username: string | null; linkedAt: string } | null };

/** Connect / disconnect Telegram. Hidden until the bot is set up on the server. */
function TelegramCard({ status, onChange }: { status: TelegramStatus | null; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );
  const linked = status?.enabled ? status.linked : null;
  // Stop checking once the chat is linked.
  useEffect(() => {
    if (linked && timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }, [linked]);

  if (!status?.enabled) return null;

  async function connect() {
    setBusy(true);
    setError("");
    // Opened before the request so phone browsers do not block it as a pop-up.
    const tab = window.open("about:blank", "_blank");
    try {
      const { url } = await apiCall<{ url: string }>("/api/telegram/link", { method: "POST" });
      if (tab) tab.location.href = url;
      else window.location.href = url;
      setWaiting(true);
      let checks = 0;
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => {
        checks += 1;
        void onChange();
        if (checks >= 60 && timer.current) {
          clearInterval(timer.current);
          timer.current = null;
          setWaiting(false);
        }
      }, 3000);
    } catch (cause) {
      tab?.close();
      setError(cause instanceof Error ? cause.message : "Could not start connecting Telegram.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      await apiCall("/api/telegram/link", { method: "DELETE" });
      setWaiting(false);
      await onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not disconnect Telegram.");
    } finally {
      setBusy(false);
    }
  }

  const who = linked?.username ? ` as @${linked.username}` : "";
  const note = !status.included
    ? linked
      ? "Paused: Telegram alerts are part of Pro. Upgrade to get them again, or disconnect."
      : "Get signals and Challenge Guard warnings, and approve trades with one tap, in Telegram. Part of Pro."
    : linked
      ? "Signals and trade approvals arrive in Telegram, with Approve and Skip buttons."
      : waiting
        ? "Press Start in the Telegram chat that opened. This page updates when it is connected."
        : "Signals, Challenge Guard warnings and one-tap trade approvals in Telegram.";
  const action = "shrink-0 self-start rounded-md px-3 py-2 text-[12px] sm:self-auto disabled:opacity-60";

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-lg border border-zinc-800 p-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="flex items-start gap-2.5">
        <Send className="mt-0.5 size-4 shrink-0 text-sky-400" aria-hidden />
        <span>
          <span className="block text-[12px] text-zinc-200">Telegram{linked ? ` · connected${who}` : ""}</span>
          <span className="block text-[11px] leading-4 text-zinc-500">{note}</span>
          {error && <span className="mt-1 block text-[11px] text-rose-300" role="alert">{error}</span>}
        </span>
      </span>
      {!status.included ? (
        <span className="flex shrink-0 gap-2 self-start sm:self-auto">
          {/* Someone who linked it on Pro and later went back to Free can still disconnect. */}
          {linked && <button type="button" onClick={() => void disconnect()} disabled={busy} className={`${action} border border-zinc-700 text-zinc-200 hover:bg-zinc-800`}>Disconnect</button>}
          <Link href="/billing" className={`${action} bg-brand-300 font-semibold text-zinc-950 hover:bg-brand-200`}>Upgrade to Pro</Link>
        </span>
      ) : linked ? (
        <button type="button" onClick={() => void disconnect()} disabled={busy} className={`${action} border border-zinc-700 text-zinc-200 hover:bg-zinc-800`}>Disconnect</button>
      ) : (
        <button type="button" onClick={() => void connect()} disabled={busy} className={`${action} bg-sky-500 font-semibold text-white hover:bg-sky-400`}>{waiting ? "Open Telegram again" : "Connect Telegram"}</button>
      )}
    </div>
  );
}
type Settings = { preferences: Preference[]; analytics: boolean };

/**
 * Settings → Notifications: per category, in the app and by email. Email
 * switches record consent; account and security email cannot be turned off.
 */
export function NotificationsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [telegram, setTelegram] = useState<TelegramStatus | null>(null);
  const loadTelegram = useCallback(async () => {
    try {
      setTelegram(await apiCall<TelegramStatus>("/api/telegram/link"));
    } catch {
      setTelegram({ enabled: false });
    }
  }, []);
  useEffect(() => {
    void loadTelegram();
  }, [loadTelegram]);
  const telegramOn = Boolean(telegram?.enabled && telegram.included && telegram.linked);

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
      <PanelTitle title="Notifications" subtitle={telegramOn ? "What reaches you in the app, by email and in Telegram" : "What reaches you in the app and by email"} />
      <TelegramCard status={telegram} onChange={loadTelegram} />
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
                {telegramOn && <th className="w-16 border-0 bg-transparent px-0 py-1.5 text-center text-[10px] font-medium normal-case tracking-normal text-zinc-500">Telegram</th>}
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
                  {telegramOn && (
                    <td className="border-0 px-0 text-center">
                      {item.telegram !== null && (
                        <Switch
                          checked={item.telegram}
                          disabled={saving !== null}
                          onCheckedChange={(checked) => void save(`${item.id}:telegram`, { category: item.id, telegram: checked })}
                          aria-label={`${item.label} in Telegram`}
                        />
                      )}
                    </td>
                  )}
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
