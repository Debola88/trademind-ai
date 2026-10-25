"use client";

import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, Eye, EyeOff, KeyRound, Mail, ShieldCheck, TrendingUp } from "lucide-react";

const sampleTicks = [
  "M 0 72 C 18 69 19 52 37 58 S 58 76 74 55 S 95 63 111 43 S 134 51 149 34 S 171 47 187 25 S 205 40 222 17 S 243 30 260 12",
  "M 0 91 C 18 81 22 96 40 75 S 60 83 77 63 S 101 71 115 50 S 137 62 154 39 S 176 48 191 31 S 211 42 228 20 S 246 25 260 9",
];

export default function LoginForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const formData = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: formData.get("email"),
          password: formData.get("password"),
          remember,
        }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Sign-in failed. Please try again.");
        return;
      }

      const requestedPath = new URLSearchParams(window.location.search).get("next");
      const nextPath =
        requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
          ? requestedPath
          : "/overview";
      window.location.assign(nextPath);
    } catch {
      setError("Unable to reach the sign-in service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-frame">
        <section className="auth-story" aria-label="TradeMind AI introduction">
          <div className="auth-brand">
            <span className="auth-brand-mark"><Activity size={23} /></span>
            <span className="auth-brand-name">TradeMind <b>AI</b></span>
          </div>

          <div className="auth-story-copy">
            <p className="auth-eyebrow"><span /> MARKET INTELLIGENCE WORKSPACE</p>
            <h1>Trade with clarity.<br /><span>Not guesswork.</span></h1>
            <p className="auth-intro">
              A focused workspace for reviewing forex signals, validating
              strategy rules, and tracking simulated trades.
            </p>
          </div>

          <div className="auth-market-card" aria-label="Illustrative market chart">
            <div className="auth-market-heading">
              <div>
                <span className="auth-pair-pill">EUR/USD <small>1H</small></span>
                <p>Illustrative market view</p>
              </div>
              <span className="auth-sample-badge">SAMPLE</span>
            </div>
            <div className="auth-chart">
              <div className="auth-chart-grid" />
              <svg viewBox="0 0 260 100" role="img" aria-label="Decorative sample price chart">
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
            <div className="auth-market-footer">
              <span><i /> Stored-candle analysis</span>
              <span><TrendingUp size={13} /> Strategy review</span>
            </div>
          </div>

          <div className="auth-story-foot">
            <span>Built for disciplined decision-making.</span>
            <span className="auth-private"><ShieldCheck size={14} /> Private workspace</span>
          </div>
        </section>

        <section className="auth-panel" aria-labelledby="auth-title">
          <div className="auth-form-wrap">
            <div className="auth-mobile-brand">
              <span className="auth-brand-mark"><Activity size={22} /></span>
              <span className="auth-brand-name">TradeMind <b>AI</b></span>
            </div>
            <div className="auth-terminal-label"><span /> TERMINAL ACCESS</div>
            <h2 id="auth-title">Welcome back</h2>
            <p className="auth-subtitle">Sign in to open your TradeMind workspace.</p>

            <form className="auth-form" onSubmit={submit}>
              <div className="auth-field">
                <label htmlFor="auth-email">Email address</label>
                <div className="auth-input-wrap">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    autoComplete="username"
                    id="auth-email"
                    name="email"
                    placeholder="name@domain.com"
                    required
                    type="email"
                    className="text-base"
                  />
                </div>
              </div>

              <div className="auth-field">
                <label htmlFor="auth-password">Password</label>
                <div className="auth-input-wrap">
                  <KeyRound size={17} aria-hidden="true" />
                  <input
                    autoComplete="current-password"
                    id="auth-password"
                    name="password"
                    placeholder="Enter your password"
                    required
                    type={showPassword ? "text" : "password"}
                    className="text-base"
                  />
                  <button
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="auth-password-toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    type="button"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="auth-form-options">
                <label className="auth-remember">
                  <input
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                    type="checkbox"
                  />
                  <span>Remember this terminal</span>
                </label>
                <span className="auth-reset-hint">Forgot password? Contact your administrator.</span>
              </div>

              {error && <p className="auth-error" role="alert">{error}</p>}

              <button className="auth-submit" disabled={busy} type="submit">
                <span>{busy ? "Signing in…" : "Initialize workspace"}</span>
                <ArrowRight size={18} />
              </button>
            </form>

            <p className="auth-account-note">
              Accounts are provisioned by your workspace administrator.
            </p>
            <div className="auth-security-note">
              <ShieldCheck size={15} />
              Sign-in is protected by a private, server-managed session.
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
