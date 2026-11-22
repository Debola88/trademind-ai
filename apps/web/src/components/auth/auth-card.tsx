"use client";

import { LegalLinks } from "@/components/marketing/site-footer";
import { BRAND_NAME } from "@trademind/shared/brand";
import { useState, type ReactNode } from "react";
import { Activity, Eye, EyeOff, KeyRound, Mail } from "lucide-react";

/** A centred card for the account pages (sign up, confirm email, reset password). */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="grid min-h-svh place-items-center bg-[#0b0e16] bg-[radial-gradient(ellipse_at_18%_10%,rgba(0,219,233,0.09),transparent_32rem),radial-gradient(ellipse_at_82%_90%,rgba(0,83,219,0.1),transparent_30rem)] p-4">
      <section
        aria-labelledby="account-title"
        className="w-full max-w-md rounded-2xl border border-white/8 bg-slate-900/60 p-6 shadow-[0_24px_90px_rgba(0,0,0,0.45)] sm:p-9"
      >
        <div className="mb-7 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-cyan-200/10 bg-slate-800/80 text-cyan-300 shadow-inner">
            <Activity size={22} />
          </span>
          <span className="text-lg font-semibold tracking-tight text-slate-100">
            {BRAND_NAME}
          </span>
        </div>
        <h1 id="account-title" className="text-2xl font-semibold tracking-[-0.03em] text-slate-100">
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-sm leading-6 text-slate-400">{subtitle}</p>}
        <div className="mt-6">{children}</div>
        {footer && <div className="mt-7 text-center text-xs leading-5 text-slate-400">{footer}</div>}
        <LegalLinks className="mt-5 text-center" />
      </section>
    </main>
  );
}

const fieldShell =
  "flex h-12 items-center gap-3 rounded-lg border border-white/6 bg-slate-900/80 px-3.5 text-slate-500 shadow-inner transition focus-within:border-cyan-300/50 focus-within:ring-2 focus-within:ring-cyan-300/10";
const fieldInput =
  "h-full min-w-0 flex-1 border-0 bg-transparent text-base text-slate-100 outline-none placeholder:text-slate-600 sm:text-sm";
const fieldLabel = "mb-2 block text-xs font-medium text-slate-300";

export function EmailField({ id = "account-email", autoComplete = "email" }: { id?: string; autoComplete?: string }) {
  return (
    <div>
      <label className={fieldLabel} htmlFor={id}>
        Email address
      </label>
      <div className={fieldShell}>
        <Mail size={17} aria-hidden="true" className="shrink-0" />
        <input
          id={id}
          name="email"
          type="email"
          required
          autoComplete={autoComplete}
          placeholder="name@domain.com"
          maxLength={254}
          onBlur={(event) => {
            event.currentTarget.value = event.currentTarget.value.trim().toLowerCase();
          }}
          className={fieldInput}
        />
      </div>
    </div>
  );
}

export function PasswordField({
  id,
  name,
  label,
  autoComplete,
  placeholder,
}: {
  id: string;
  name: string;
  label: string;
  autoComplete: "new-password" | "current-password";
  placeholder?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label className={fieldLabel} htmlFor={id}>
        {label}
      </label>
      <div className={fieldShell}>
        <KeyRound size={17} aria-hidden="true" className="shrink-0" />
        <input
          id={id}
          name={name}
          type={shown ? "text" : "password"}
          required
          minLength={12}
          maxLength={256}
          autoComplete={autoComplete}
          placeholder={placeholder}
          className={fieldInput}
        />
        <button
          type="button"
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          onClick={() => setShown((value) => !value)}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          {shown ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

export function SubmitButton({ busy, children, busyText }: { busy: boolean; children: ReactNode; busyText: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="flex h-12 w-full items-center justify-center rounded-lg bg-cyan-300 px-4 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/10 transition hover:brightness-105 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
    >
      {busy ? busyText : children}
    </button>
  );
}

export function Notice({ kind, children }: { kind: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-rose-400/20 bg-rose-400/[0.07] text-rose-200",
    success: "border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-200",
    info: "border-white/10 bg-white/[0.04] text-slate-300",
  }[kind];
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2.5 text-xs leading-5 ${styles}`}>
      {children}
    </p>
  );
}

/** POSTs JSON and returns the parsed body, or an Error carrying the server's own message. */
export async function postJson<T = Record<string, unknown>>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      result && typeof result === "object" && "error" in result && typeof (result as { error: unknown }).error === "string"
        ? (result as { error: string }).error
        : `The request failed (HTTP ${response.status}).`;
    throw Object.assign(new Error(message), {
      code:
        result && typeof result === "object" && "code" in result ? String((result as { code: unknown }).code) : undefined,
    });
  }
  return result as T;
}
