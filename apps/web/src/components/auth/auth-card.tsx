"use client";

import { LegalLinks } from "@/components/marketing/site-footer";
import { BRAND_NAME } from "@trademind/shared/brand";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { cn } from "@/components/ui/button";
import { AuthBackdrop, BrandLockup, delay, enter, sheen } from "./auth-shell";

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
    <AuthBackdrop className="flex flex-col items-center px-4 py-10 sm:justify-center">
      <Link href="/" className={cn(enter, "mb-8")} style={delay(0)} aria-label={`${BRAND_NAME} home`}>
        <BrandLockup />
      </Link>
      <section
        aria-labelledby="account-title"
        className={cn(enter, "w-full max-w-[440px] rounded-2xl border border-white/[0.07] bg-[#0c0e12]/80 p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:p-9")}
        style={delay(120)}
      >
        <h1 id="account-title" className="text-[26px] font-semibold leading-tight tracking-[-0.035em] text-zinc-50">
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-sm leading-6 text-zinc-400">{subtitle}</p>}
        <div className="mt-7">{children}</div>
        {footer && <div className="mt-8 border-t border-white/[0.06] pt-6 text-center text-[13px] leading-5 text-zinc-500">{footer}</div>}
      </section>
      <div className={cn(enter, "mt-6")} style={delay(240)}>
        <LegalLinks className="text-center" />
      </div>
    </AuthBackdrop>
  );
}

const fieldShell =
  "flex h-12 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 text-zinc-500 transition duration-300 hover:border-white/[0.14] focus-within:border-brand-300/60 focus-within:bg-white/[0.04] focus-within:text-brand-300 focus-within:shadow-[0_0_0_4px_rgba(212,249,74,0.08),0_0_28px_-8px_rgba(212,249,74,0.35)]";
// 16px at every size: phones and tablets zoom into any text box smaller than that.
// (The app's root font is 13px, so text-base would only be 13px here.)
const fieldInput =
  "h-full min-w-0 flex-1 border-0 bg-transparent text-[16px] text-zinc-100 outline-none placeholder:text-zinc-600";
const fieldLabel = "mb-2 block text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400";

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
          className="-mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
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
      className={cn(
        sheen,
        "flex h-12 w-full items-center justify-center rounded-xl bg-brand-300 px-4 text-[15px] font-semibold text-zinc-950 shadow-[0_10px_40px_-12px_rgba(212,249,74,0.6)] transition duration-300 hover:-translate-y-px hover:bg-brand-200 active:translate-y-0 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07080b]",
      )}
    >
      {busy ? busyText : children}
    </button>
  );
}

export function Notice({ kind, children }: { kind: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-rose-400/20 bg-rose-400/[0.07] text-rose-200",
    success: "border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-200",
    info: "border-white/10 bg-white/[0.04] text-zinc-300",
  }[kind];
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`rounded-xl border px-3.5 py-3 text-xs leading-5 ${styles}`}>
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
