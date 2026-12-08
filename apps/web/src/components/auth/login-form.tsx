"use client";

import { LegalLinks } from "@/components/marketing/site-footer";
import { BRAND_NAME } from "@trademind/shared/brand";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { cn } from "@/components/ui/button";
import { postJson } from "./auth-card";
import { AuthBackdrop, BrandLockup, RisingWords, StrategyShowcase, delay, enter, serifClass, sheen } from "./auth-shell";
import { TwoFactorStep } from "./two-factor-step";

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

  const field =
    "group flex h-12 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 text-zinc-500 transition duration-300 hover:border-white/[0.14] focus-within:border-brand-300/60 focus-within:bg-white/[0.04] focus-within:text-brand-300 focus-within:shadow-[0_0_0_4px_rgba(212,249,74,0.08),0_0_28px_-8px_rgba(212,249,74,0.35)]";
  // 16px at every size: phones and tablets zoom into any text box smaller than that.
  const input = "h-full min-w-0 flex-1 border-0 bg-transparent text-[16px] text-zinc-100 outline-none placeholder:text-zinc-600";
  const label = "mb-2 block text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400";

  return (
    <AuthBackdrop className="grid lg:h-svh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <section className="relative hidden h-svh flex-col justify-between gap-[clamp(12px,2.5vh,36px)] overflow-hidden border-r border-white/[0.06] px-12 py-[clamp(20px,4.5vh,48px)] lg:flex xl:px-16" aria-label={`${BRAND_NAME} introduction`}>
        <Link href="/" className={enter} style={delay(0)} aria-label={`${BRAND_NAME} home`}>
          <BrandLockup />
        </Link>

        <div className="max-w-2xl">
          <p className={cn(enter, "font-mono text-[11px] uppercase tracking-[0.22em] text-brand-300")} style={delay(100)}>
            Your trading desk
          </p>
          <h1 className="mt-[clamp(10px,2vh,20px)] text-[clamp(34px,5.8vh,56px)] font-semibold leading-[1.04] tracking-[-0.045em] text-zinc-50">
            <RisingWords text="Trade with clarity," start={180} className="whitespace-nowrap" />
            <br />
            <RisingWords text="not guesswork." start={420} className={cn(serifClass, "text-brand-300")} />
          </h1>
          <p className={cn(enter, "mt-[clamp(12px,2.4vh,24px)] max-w-md text-[15px] leading-7 text-zinc-400 [@media(max-height:640px)]:hidden")} style={delay(650)}>
            Put your strategy into rules, test it on years of prices with costs included, then forward test it live in paper money before you risk any.
          </p>
        </div>

        <div className={cn(enter, "w-full max-w-[min(36rem,60vh)]")} style={delay(450)}>
          <StrategyShowcase start={900} />
        </div>

        <ul className="grid max-w-xl grid-cols-3 gap-6 text-[12px] leading-5 text-zinc-400 [@media(max-height:880px)]:hidden">
          {[
            ["Costs included", "Spread, slippage and commission in every test."],
            ["Paper first", "Prove it live before a broker sees an order."],
            ["Your rules", "Written in words or built rule by rule."],
          ].map(([title, body], index) => (
            <li key={title} className={enter} style={delay(1100 + index * 120)}>
              <span className="mb-2 block h-px w-8 bg-brand-300/60" aria-hidden="true" />
              <span className="block font-medium text-zinc-200">{title}</span>
              {body}
            </li>
          ))}
        </ul>
      </section>

      <section className="relative flex min-h-svh items-center justify-center overflow-y-auto px-5 py-12 sm:px-10 lg:h-svh lg:min-h-0" aria-labelledby="auth-title">
        <div className="w-full max-w-[400px]">
          <Link href="/" className={cn(enter, "mb-12 inline-flex lg:hidden")} style={delay(0)} aria-label={`${BRAND_NAME} home`}>
            <BrandLockup />
          </Link>

          <p className={cn(enter, "flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-zinc-500")} style={delay(150)}>
            <span className="h-1.5 w-1.5 rounded-full bg-brand-300 shadow-[0_0_10px_rgba(212,249,74,0.8)]" aria-hidden="true" />
            {needsCode ? "Two-step sign-in" : "Sign in"}
          </p>
          <h2 id="auth-title" className={cn(enter, "mt-4 text-[34px] font-semibold leading-tight tracking-[-0.035em] text-zinc-50")} style={delay(230)}>
            {needsCode ? (
              <>One more <span className={cn(serifClass, "text-brand-300")}>step</span></>
            ) : (
              <>Welcome <span className={cn(serifClass, "text-brand-300")}>back</span></>
            )}
          </h2>
          <p className={cn(enter, "mt-2 text-sm leading-6 text-zinc-400")} style={delay(300)}>
            {needsCode ? "Your password was correct. Enter the code from your authenticator app." : `Sign in to your ${BRAND_NAME} workspace.`}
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
            <form className="mt-9 space-y-5" onSubmit={submit}>
              <div className={enter} style={delay(380)}>
                <label className={label} htmlFor="auth-email">Email address</label>
                <div className={field}>
                  <Mail size={17} aria-hidden="true" className="shrink-0 transition-colors" />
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
                    className={input}
                  />
                </div>
              </div>

              <div className={enter} style={delay(460)}>
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <label className={cn(label, "mb-0")} htmlFor="auth-password">Password</label>
                  <Link href="/forgot-password" className="text-xs text-zinc-400 transition hover:text-brand-300">
                    Forgot password?
                  </Link>
                </div>
                <div className={field}>
                  <KeyRound size={17} aria-hidden="true" className="shrink-0 transition-colors" />
                  <input
                    autoComplete="current-password"
                    id="auth-password"
                    name="password"
                    placeholder="Enter your password"
                    required
                    type={showPassword ? "text" : "password"}
                    className={input}
                  />
                  <button
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="-mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                    onClick={() => setShowPassword((value) => !value)}
                    type="button"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <label className={cn(enter, "flex w-fit cursor-pointer items-center gap-2.5 text-[13px] text-zinc-400 transition hover:text-zinc-200")} style={delay(530)}>
                <input
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  type="checkbox"
                  className="h-4 w-4 rounded accent-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                />
                <span>Keep me signed in</span>
              </label>

              {error && <p className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-3.5 py-3 text-xs leading-5 text-rose-200" role="alert">{error}</p>}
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

              <div className={enter} style={delay(600)}>
                <button
                  className={cn(
                    sheen,
                    "group/button flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-300 px-4 text-[15px] font-semibold text-zinc-950 shadow-[0_10px_40px_-12px_rgba(212,249,74,0.6)] transition duration-300 hover:-translate-y-px hover:bg-brand-200 hover:shadow-[0_16px_50px_-12px_rgba(212,249,74,0.75)] active:translate-y-0 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07080b]",
                  )}
                  disabled={busy}
                  type="submit"
                >
                  <span>{busy ? "Signing in…" : "Sign in"}</span>
                  <ArrowRight size={17} className="transition-transform duration-300 group-hover/button:translate-x-0.5" />
                </button>
              </div>
            </form>
          )}

          <div className={cn(enter, "mt-9 border-t border-white/[0.06] pt-6 text-center text-[13px] leading-5 text-zinc-500")} style={delay(700)}>
            {signupOpen ? (
              <>
                New to {BRAND_NAME}?{" "}
                <Link href="/signup" className="font-medium text-zinc-200 underline decoration-brand-300/50 underline-offset-4 transition hover:text-brand-300">
                  Create an account
                </Link>
              </>
            ) : (
              "New accounts are by invitation for now."
            )}
            <LegalLinks className="mt-4 text-center" />
          </div>
        </div>
      </section>
    </AuthBackdrop>
  );
}
