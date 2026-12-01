"use client";

import { LegalLinks } from "@/components/marketing/site-footer";
import { BRAND_NAME } from "@trademind/shared/brand";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, Eye, EyeOff, KeyRound, Mail, TrendingUp } from "lucide-react";
import { postJson } from "./auth-card";
import { TwoFactorStep } from "./two-factor-step";

const sampleTicks = [
  "M 0 72 C 18 69 19 52 37 58 S 58 76 74 55 S 95 63 111 43 S 134 51 149 34 S 171 47 187 25 S 205 40 222 17 S 243 30 260 12",
  "M 0 91 C 18 81 22 96 40 75 S 60 83 77 63 S 101 71 115 50 S 137 62 154 39 S 176 48 191 31 S 211 42 228 20 S 246 25 260 9",
];

export default function LoginForm({ signupOpen = false }: { signupOpen?: boolean }) {
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [error, setError] = useState("");
  // Set when the password was right but the email is not confirmed yet.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const [resendNote, setResendNote] = useState("");
  // Set when the password was right and the account also needs a code.
  const [needsCode, setNeedsCode] = useState(false);

  function goToRequestedPage() {
    const requestedPath = new URLSearchParams(window.location.search).get("next");
    const nextPath =
      requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
        ? requestedPath
        : "/overview";
    window.location.assign(nextPath);
  }

  async function resendConfirmation() {
    if (resendBusy) return;
    setResendBusy(true);
    setResendNote("");
    try {
      const result = await postJson<{ message?: string; error?: string }>("/api/auth/resend-verification", {
        email: unconfirmedEmail,
      });
      setResendNote(result.message ?? result.error ?? "Please try again in a moment.");
    } catch (cause) {
      setResendNote(cause instanceof Error ? cause.message : "Could not reach the server. Check your connection and try again.");
    } finally {
      setResendBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setUnconfirmedEmail("");
    setResendNote("");
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim().toLowerCase();

    try {
      const result = await postJson<{ success?: boolean; twoFactorRequired?: boolean }>("/api/auth/login", {
        email,
        password: formData.get("password"),
        remember,
      });
      if (result.twoFactorRequired) {
        setNeedsCode(true);
        return;
      }
      if (!result.success) throw new Error("Sign-in failed. Please try again.");
      goToRequestedPage();
    } catch (cause) {
      const code = cause instanceof Error && "code" in cause ? String((cause as Error & { code?: unknown }).code) : "";
      setError(cause instanceof Error ? cause.message : "Unable to reach the sign-in service. Check your connection and try again.");
      if (code === "EMAIL_NOT_VERIFIED") setUnconfirmedEmail(email);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-svh place-items-center bg-[#07080b] p-0 bg-[radial-gradient(ellipse_at_18%_10%,rgba(0,219,233,0.09),transparent_32rem),radial-gradient(ellipse_at_82%_90%,rgba(0,83,219,0.1),transparent_30rem)] sm:p-4 lg:p-6">
      <div className="mx-auto flex w-full max-w-[4/5] flex-col overflow-hidden border border-white/6 bg-[#07080b] shadow-2xl sm:min-h-[calc(100svh-2rem)] sm:rounded-2xl lg:min-h-[max(640px,calc(100svh-3rem))] lg:flex-row">
        <section
          className="relative hidden w-full flex-col justify-between overflow-hidden bg-[linear-gradient(145deg,rgba(24,27,36,0.9),rgba(11,14,22,0.96))] p-10 lg:flex lg:w-[50%] xl:p-12"
          aria-label={`${BRAND_NAME} introduction`}
        >
          <div className="pointer-events-none absolute -left-32 -top-32 h-80 w-80 rounded-full bg-brand-400/10 blur-[100px]" />
          <div className="pointer-events-none absolute -bottom-40 right-0 h-96 w-96 rounded-full bg-blue-700/10 blur-[100px]" />

          <div className="relative z-10 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-brand-200/10 bg-zinc-800/80 text-brand-300 shadow-inner">
              <Activity size={23} />
            </span>
            <span className="text-lg font-semibold tracking-tight text-zinc-100">
              {BRAND_NAME}
            </span>
          </div>

          <div className="relative z-10 mt-10 max-w-2xl">
            <p className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-300 shadow-[0_0_12px_rgba(0,240,255,0.7)]" />
              MARKET INTELLIGENCE WORKSPACE
            </p>
            <h1 className="mt-5 text-5xl font-semibold leading-[1.08] tracking-[-0.045em] text-zinc-100 xl:text-6xl">
              Trade with clarity.<br /><span className="text-brand-300">Not guesswork.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-6 text-zinc-400">
              A focused workspace for reviewing forex signals, validating
              strategy rules, and tracking simulated trades.
            </p>
          </div>

          <div className="z-10 my-4 rounded-2xl border border-white/6 bg-zinc-900/70 p-4 shadow-2xl backdrop-blur-xl" aria-label="Illustrative market chart">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-2 rounded-md bg-zinc-800 px-3 py-1.5 text-xs font-semibold tracking-wide text-zinc-100">
                  EUR/USD <small className="rounded bg-brand-300/10 px-1.5 py-0.5 text-[9px] font-bold tracking-widest text-brand-300">1H</small>
                </span>
                <p className="mt-2 text-[11px] text-zinc-500">Illustrative market view</p>
              </div>
              <span className="rounded border border-amber-300/15 bg-amber-300/6 px-2 py-1 text-[9px] font-bold tracking-[0.15em] text-amber-200/80">SAMPLE</span>
            </div>
            <div className="relative mt-4 h-32 overflow-hidden rounded-lg bg-zinc-950/50">
              <div className="absolute inset-0 bg-[repeating-linear-gradient(0deg,transparent_0,transparent_24%,rgba(148,163,184,0.08)_25%),repeating-linear-gradient(90deg,transparent_0,transparent_12.4%,rgba(148,163,184,0.08)_12.5%)]" />
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 260 100" role="img" aria-label="Decorative sample price chart">
                <defs>
                  <linearGradient id="auth-chart-fill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="#00dbe9" stopOpacity=".24" />
                    <stop offset="1" stopColor="#00dbe9" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={`${sampleTicks[0]} L 260 100 L 0 100 Z`} fill="url(#auth-chart-fill)" />
                <path d={sampleTicks[1]} fill="none" stroke="#00dbe9" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[10px] text-zinc-400">
              <span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(110,251,190,0.5)]" /> Stored-candle analysis</span>
              <span className="flex items-center gap-1.5"><TrendingUp size={13} /> Strategy review</span>
            </div>
          </div>
        </section>

        <section
          className="relative flex w-full flex-1 items-center justify-center bg-[#07080b] px-5 py-8 sm:px-10 sm:py-12 lg:w-[46%] lg:p-10 xl:p-14 max-lg:mx-auto max-lg:min-h-[calc(100svh-2rem)] max-lg:max-w-130 max-lg:rounded-3xl max-lg:border max-lg:border-white/8 max-lg:bg-[radial-gradient(ellipse_at_50%_0%,rgba(21,43,57,0.42),transparent_62%),#07080b] max-lg:shadow-[0_24px_90px_rgba(0,0,0,0.45)] max-sm:px-5 max-sm:py-10 max-[380px]:min-h-[calc(100svh-1rem)] max-[380px]:rounded-2xl max-[380px]:px-4 max-[380px]:py-8"
          aria-labelledby="auth-title"
        >
          <div className="relative z-10 w-full max-w-105 max-lg:max-w-100">
            <div className="mb-9 hidden items-center gap-3 max-lg:flex max-[380px]:mb-7">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-brand-200/10 bg-zinc-800/80 text-brand-300 shadow-inner">
                <Activity size={22} />
              </span>
              <span className="text-lg font-semibold tracking-tight text-zinc-100">
                {BRAND_NAME}
              </span>
            </div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-md bg-zinc-800/80 px-2.5 py-1.5 text-[9px] font-semibold tracking-[0.14em] text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-300 shadow-[0_0_12px_rgba(0,240,255,0.7)]" />
              TERMINAL ACCESS
            </div>
            <h2 id="auth-title" className="text-3xl font-semibold tracking-[-0.035em] text-zinc-100 max-lg:text-[2rem] max-lg:leading-tight">
              {needsCode ? "Two-step sign-in" : "Welcome back"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              {needsCode ? "Your password was correct. One more step." : `Sign in to open your ${BRAND_NAME} workspace.`}
            </p>

            {needsCode ? (
              <TwoFactorStep
                onSignedIn={goToRequestedPage}
                onRestart={(reason) => {
                  setNeedsCode(false);
                  setError(reason === "expired" ? "This sign-in expired. Enter your password again." : "");
                }}
              />
            ) : (
            <form className="mt-8 space-y-5 max-lg:mt-7" onSubmit={submit}>
              <div>
                <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 max-lg:mb-2.5 max-lg:text-[11px] max-lg:normal-case max-lg:tracking-normal max-lg:text-zinc-300" htmlFor="auth-email">Email address</label>
                <div className="flex h-12 items-center gap-3 rounded-lg border border-white/6 bg-zinc-900/80 px-3.5 text-zinc-500 shadow-inner transition focus-within:border-brand-300/50 focus-within:bg-zinc-900 focus-within:ring-2 focus-within:ring-brand-300/10 max-lg:h-13.5 max-lg:rounded-xl max-lg:border-white/9 max-lg:bg-zinc-950/70 max-lg:px-4">
                  <Mail size={17} aria-hidden="true" className="shrink-0" />
                  <input
                    autoComplete="username"
                    id="auth-email"
                    name="email"
                    placeholder="name@domain.com"
                    required
                    type="email"
                    maxLength={254}
                    onBlur={(event) => {
                      event.currentTarget.value = event.currentTarget.value.trim().toLowerCase();
                    }}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600 max-lg:text-base"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 max-lg:mb-2.5 max-lg:text-[11px] max-lg:normal-case max-lg:tracking-normal max-lg:text-zinc-300" htmlFor="auth-password">Password</label>
                <div className="flex h-12 items-center gap-3 rounded-lg border border-white/6 bg-zinc-900/80 px-3.5 text-zinc-500 shadow-inner transition focus-within:border-brand-300/50 focus-within:bg-zinc-900 focus-within:ring-2 focus-within:ring-brand-300/10 max-lg:h-13.5 max-lg:rounded-xl max-lg:border-white/9 max-lg:bg-zinc-950/70 max-lg:px-4">
                  <KeyRound size={17} aria-hidden="true" className="shrink-0" />
                  <input
                    autoComplete="current-password"
                    id="auth-password"
                    name="password"
                    placeholder="Enter your password"
                    required
                    type={showPassword ? "text" : "password"}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600 max-lg:text-base"
                  />
                  <button
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                    onClick={() => setShowPassword((value) => !value)}
                    type="button"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 max-sm:items-start max-[380px]:flex-col">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
                  <input
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                    type="checkbox"
                    className="h-4 w-4 accent-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                  />
                  <span>Remember this terminal</span>
                </label>
                <Link href="/forgot-password" className="text-xs text-brand-300 hover:underline">
                  Forgot password?
                </Link>
              </div>

              {error && <p className="rounded-lg border border-rose-400/20 bg-rose-400/[0.07] px-3 py-2.5 text-xs leading-5 text-rose-200" role="alert">{error}</p>}
              {unconfirmedEmail && (
                <div className="text-xs leading-5 text-zinc-300">
                  <button
                    type="button"
                    onClick={() => void resendConfirmation()}
                    disabled={resendBusy}
                    className="text-brand-300 hover:underline disabled:cursor-wait disabled:opacity-60"
                  >
                    {resendBusy ? "Sending…" : "Send me a new confirmation email"}
                  </button>
                  {resendNote && <p className="mt-2 text-zinc-400" role="status" aria-live="polite">{resendNote}</p>}
                </div>
              )}

              <button className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-300 px-4 text-sm font-semibold text-zinc-950 shadow-lg shadow-brand-500/10 transition hover:brightness-105 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60 max-lg:h-13.5 max-lg:rounded-xl max-lg:text-[15px]" disabled={busy} type="submit">
                <span>{busy ? "Signing in…" : "Initialize workspace"}</span>
                <ArrowRight size={18} />
              </button>
            </form>
            )}

            <p className="mt-7 text-center text-xs leading-5 text-zinc-400 max-lg:mt-6 max-[380px]:text-left">
              {signupOpen ? (
                <>
                  New to {BRAND_NAME}?{" "}
                  <Link href="/signup" className="text-brand-300 hover:underline">
                    Create an account
                  </Link>
                </>
              ) : (
                "Accounts are provisioned by your workspace administrator."
              )}
            </p>
            <LegalLinks className="mt-4 text-center" />
          </div>
        </section>
      </div>
    </main>
  );
}
