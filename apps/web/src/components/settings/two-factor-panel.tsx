"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { Copy, Download, KeyRound } from "lucide-react";
import { PanelTitle } from "../pages/shared";

type Status = { enabled: boolean; enabledAt: string | null; recoveryCodesLeft: number };
type View =
  | { name: "loading" }
  | { name: "error"; message: string }
  | { name: "off" }
  | { name: "setup"; secret: string; qr: string }
  | { name: "codes"; codes: string[] }
  | { name: "on"; status: Status };

async function call<T>(method: "GET" | "POST", body?: unknown): Promise<T> {
  const response = await fetch("/api/auth/two-factor", {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Request failed (HTTP ${response.status}).`);
  return result;
}

const field = "h-9 w-full rounded-md border border-zinc-700 bg-zinc-950/70 px-3 text-sm text-zinc-100 outline-none focus:border-brand-300/60";

/** Settings → Security: turn two-step sign-in with an authenticator app on or off. */
export function TwoFactorPanel() {
  const [view, setView] = useState<View>({ name: "loading" });
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const status = await call<Status>("GET");
      setView(status.enabled ? { name: "on", status } : { name: "off" });
    } catch (cause) {
      setView({ name: "error", message: cause instanceof Error ? cause.message : "Could not load security settings." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const startSetup = () =>
    run(async () => {
      const { secret, otpauthUri } = await call<{ secret: string; otpauthUri: string }>("POST", { action: "setup" });
      const qr = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 176, color: { dark: "#0b1220", light: "#ffffff" } });
      setCode("");
      setView({ name: "setup", secret, qr });
    });

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      const result = await call<{ recoveryCodes: string[] }>("POST", { action: "enable", code });
      setCode("");
      setView({ name: "codes", codes: result.recoveryCodes });
    });
  };

  const turnOff = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      await call("POST", { action: "disable", password, code });
      setPassword("");
      setCode("");
      setView({ name: "off" });
    });
  };

  function downloadCodes(codes: string[]) {
    const blob = new Blob([`CorraTrade backup codes\nEach code works once.\n\n${codes.join("\n")}\n`], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "corratrade-backup-codes.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <section className="panel" id="two-step" aria-labelledby="two-factor-title">
      <PanelTitle title="Two-step sign-in" subtitle="A code from an authenticator app, as well as your password" />

      {view.name === "loading" && <div className="mt-3 h-16 animate-pulse rounded-md bg-zinc-800/50" aria-label="Loading" />}

      {view.name === "error" && (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-rose-200">
          <p role="alert">{view.message}</p>
          <button type="button" className="secondary-button" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {view.name === "off" && (
        <>
          <div className="settings-info">
            <span>Status</span>
            <strong>Off</strong>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-zinc-400">
            Required before you connect a live broker account. Works with Google Authenticator, 1Password, Authy and any app that supports TOTP codes.
          </p>
          {error && <p className="mt-3 text-xs text-rose-300" role="alert">{error}</p>}
          <button type="button" className="primary-button mt-4" disabled={busy} onClick={() => void startSetup()}>
            <KeyRound size={14} aria-hidden="true" /> {busy ? "Preparing…" : "Set up two-step sign-in"}
          </button>
        </>
      )}

      {view.name === "setup" && (
        <form className="mt-4 grid gap-5 sm:grid-cols-[176px_1fr]" onSubmit={confirm}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing to optimise */}
          <img src={view.qr} alt="QR code to add this account to your authenticator app" width={176} height={176} className="rounded-md" />
          <div className="space-y-4 text-[11px] leading-5 text-zinc-400">
            <ol className="list-decimal space-y-1 pl-4">
              <li>Scan the code with your authenticator app.</li>
              <li>Enter the 6-digit code it shows to finish.</li>
            </ol>
            <div>
              <p className="mb-1 text-zinc-500">Can&apos;t scan? Enter this key instead:</p>
              <code className="block break-all rounded bg-zinc-950/70 px-2 py-1.5 font-mono text-[11px] tracking-wider text-zinc-200">
                {view.secret.match(/.{1,4}/g)?.join(" ")}
              </code>
            </div>
            <div>
              <label htmlFor="two-factor-confirm" className="mb-1 block text-zinc-300">Code from the app</label>
              <input
                id="two-factor-confirm"
                className={`${field} max-w-40 text-center font-mono tracking-[0.3em]`}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
            {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" className="primary-button" disabled={busy || code.length !== 6}>
                {busy ? "Checking…" : "Turn on"}
              </button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setView({ name: "off" })}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {view.name === "codes" && (
        <div className="mt-4 space-y-4">
          <p className="text-[11px] leading-5 text-zinc-300">
            Two-step sign-in is on. Save these backup codes somewhere safe. If you lose your phone, each one lets you sign in once. They will not be shown again.
          </p>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-md border border-zinc-800 bg-zinc-950/60 p-4 font-mono text-[12px] text-zinc-100 sm:grid-cols-5">
            {view.codes.map((value) => <li key={value}>{value}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                void navigator.clipboard.writeText(view.codes.join("\n")).then(() => setCopied(true));
              }}
            >
              <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className="secondary-button" onClick={() => downloadCodes(view.codes)}>
              <Download size={13} aria-hidden="true" /> Download .txt
            </button>
            <button type="button" className="primary-button" onClick={() => { setCopied(false); void load(); }}>
              I&apos;ve saved them
            </button>
          </div>
        </div>
      )}

      {view.name === "on" && (
        <>
          <div className="settings-info">
            <span>Status</span>
            <strong className="text-emerald-300">On</strong>
          </div>
          {view.status.enabledAt && (
            <div className="settings-info">
              <span>Turned on</span>
              <strong>{new Date(view.status.enabledAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</strong>
            </div>
          )}
          <div className="settings-info">
            <span>Backup codes left</span>
            <strong className={view.status.recoveryCodesLeft <= 2 ? "text-amber-300" : undefined}>{view.status.recoveryCodesLeft} of 10</strong>
          </div>
          <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={turnOff}>
            <div>
              <label htmlFor="two-factor-off-password" className="mb-1 block text-[11px] text-zinc-400">Password</label>
              <input id="two-factor-off-password" type="password" autoComplete="current-password" className={field} value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
            <div>
              <label htmlFor="two-factor-off-code" className="mb-1 block text-[11px] text-zinc-400">Current code or backup code</label>
              <input id="two-factor-off-code" autoComplete="one-time-code" className={`${field} font-mono`} value={code} onChange={(event) => setCode(event.target.value)} />
            </div>
            <button type="submit" className="button danger" disabled={busy || !password || !code}>
              {busy ? "Turning off…" : "Turn off"}
            </button>
          </form>
          {error && <p className="mt-3 text-xs text-rose-300" role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
