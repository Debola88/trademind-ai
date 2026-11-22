"use client";

import { useState } from "react";
import { ShieldCheck, Trash2 } from "lucide-react";
import { PanelTitle } from "./shared";

export function SettingsPage({ accountEmail }: { accountEmail: string }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      <section className="panel">
        <PanelTitle
          title="Data & safety"
          subtitle="Current prototype capabilities and limits"
        />
        <div className="settings-info">
          <span>Market data</span>
          <strong>Historical candles stored in PostgreSQL</strong>
        </div>
        <div className="settings-info">
          <span>Signal review</span>
          <strong>OpenAI model via server-side API</strong>
        </div>
        <div className="settings-info">
          <span>Broker execution</span>
          <strong className="red">Disabled</strong>
        </div>
        <div className="settings-info">
          <span>Persistence</span>
          <strong>Trades in PostgreSQL; strategy and results in browser storage</strong>
        </div>
        <div className="notice-box">
          <ShieldCheck size={17} />
          <p>
            OpenAI reviews historical indicator and rule context only. Its
            qualitative score is not a probability, prediction, or trade order.
            Configure OPENAI_API_KEY on the server; if the provider is
            unavailable, the interface labels the local rules fallback.
            Broker credentials, live order endpoints, and a hard
            maximum-drawdown stop are not part of this prototype.
          </p>
        </div>
      </section>
      <section className="panel">
        <PanelTitle
          title="Account and data"
          subtitle="Permanent account controls"
        />
        <div className="settings-info">
          <span>Signed-in account</span>
          <strong>{accountEmail || "Loading…"}</strong>
        </div>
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
            <label className="block text-xs text-slate-300" htmlFor="delete-confirmation">
              Type <strong>DELETE</strong> to confirm
            </label>
            <input
              id="delete-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={busy}
              autoComplete="off"
              className="w-full rounded-lg border border-rose-400/30 bg-slate-950/70 px-3 py-2 text-sm text-slate-100"
            />
            {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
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
