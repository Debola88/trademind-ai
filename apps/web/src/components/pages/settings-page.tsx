"use client";

import { useState } from "react";
import { ShieldCheck, Trash2 } from "lucide-react";
import { MarketsPanel } from "../settings/markets-panel";
import { NotificationsPanel } from "../settings/notifications-panel";
import { ConnectionsPanel } from "../settings/connections-panel";
import { RiskCapsPanel } from "../settings/risk-caps-panel";
import { TeamPanel } from "../settings/team-panel";
import { TwoFactorPanel } from "../settings/two-factor-panel";
import { PanelTitle } from "./shared";
import { useErrorToast } from "@/lib/client/use-error-toast";

export function SettingsPage({ accountEmail }: { accountEmail: string }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useErrorToast(error);

  async function deleteAccount() {
    if (confirmation !== "DELETE") return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/account", { method: "DELETE" });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          result && typeof result === "object" && "error" in result
            ? String((result as { error: unknown }).error)
            : "Account deletion failed.";
        throw new Error(message);
      }
      window.location.assign("/login");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account deletion failed.");
      setBusy(false);
    }
  }

  return (
    <div className="settings-layout">
      <NotificationsPanel />
      <ConnectionsPanel />
      <RiskCapsPanel />
      <section className="panel">
        <PanelTitle
          title="Data & safety"
          subtitle="What CorraTrade does with your data and your trades"
        />
        <div className="settings-info">
          <span>Market data</span>
          <strong>Closed candles, refreshed through the day</strong>
        </div>
        <div className="settings-info">
          <span>Signals</span>
          <strong>Your strategy&apos;s rules, checked on every closed candle</strong>
        </div>
        <div className="settings-info">
          <span>Orders</span>
          <strong>Only through brokers you connect, within your permissions</strong>
        </div>
        <div className="settings-info">
          <span>Saved</span>
          <strong>Strategies, tests and trades are stored on your account</strong>
        </div>
        <div className="notice-box">
          <ShieldCheck size={17} />
          <p>
            AI turns your words into rules and explains signals. It never
            opens, changes or sizes a trade: every order comes from your
            strategy&apos;s rules and the limits you set. Broker logins are
            encrypted, and past results do not predict future ones.
          </p>
        </div>
      </section>
      <TeamPanel />
      <TwoFactorPanel />
      <MarketsPanel />
      <section className="panel">
        <PanelTitle
          title="Account and data"
          subtitle="Permanent account controls"
        />
        <div className="settings-info">
          <span>Signed-in account</span>
          <strong>{accountEmail || "Loading…"}</strong>
        </div>
        <div className="settings-info">
          <span>Your data</span>
          <a href="/api/account/export" download className="text-[12px] text-brand-300 hover:underline">
            Download everything we hold about you (JSON)
          </a>
        </div>
        <div className="settings-info">
          <span>Activity log</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            <a href="/api/account/activity-log?days=365" download className="text-brand-300 hover:underline">
              Last 12 months (CSV)
            </a>
            <a href="/api/account/activity-log?days=90" download className="text-brand-300 hover:underline">
              Last 90 days (CSV)
            </a>
          </span>
        </div>
        <p className="micro-disclaimer">
          The activity log lists every order step and every change to a running strategy, in time order, for your own records or a review. It is not a broker statement.
        </p>
        <div className="notice-box">
          <Trash2 size={17} />
          <p>
            Deleting your account removes its saved strategies, test runs,
            paper trades, subscriptions, sessions and sign-in data. This cannot
            be undone.
          </p>
        </div>
        {!confirmOpen ? (
          <button
            type="button"
            className="button danger mt-4"
            onClick={() => setConfirmOpen(true)}
          >
            Delete account
          </button>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-zinc-300" htmlFor="delete-confirmation">
              Type <strong>DELETE</strong> to confirm
            </label>
            <input
              id="delete-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={busy}
              autoComplete="off"
              className="w-full rounded-lg border border-rose-400/30 bg-zinc-950/70 px-3 py-2 text-sm text-zinc-100"
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="button danger"
                disabled={busy || confirmation !== "DELETE"}
                onClick={() => void deleteAccount()}
              >
                {busy ? "Deleting…" : "Permanently delete"}
              </button>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => {
                  setConfirmOpen(false);
                  setConfirmation("");
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
