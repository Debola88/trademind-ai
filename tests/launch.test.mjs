import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as health } from "../apps/web/src/app/api/health/route.ts";
import robots from "../apps/web/src/app/robots.ts";
import sitemap from "../apps/web/src/app/sitemap.ts";
import { proxy } from "../apps/web/src/proxy.ts";
import ForgotPasswordForm from "../apps/web/src/components/auth/forgot-password-form.tsx";
import LoginForm from "../apps/web/src/components/auth/login-form.tsx";
import SignupForm from "../apps/web/src/components/auth/signup-form.tsx";
import { Landing } from "../apps/web/src/components/marketing/landing/landing.tsx";
import { Privacy } from "../apps/web/src/components/marketing/privacy.tsx";
import { Terms } from "../apps/web/src/components/marketing/terms.tsx";
import { EXAMPLE_RESULTS } from "../apps/web/src/lib/launch/example-results.ts";

const render = (element) => renderToStaticMarkup(element);

function withEnv(changes, body) {
  const previous = {};
  for (const [key, value] of Object.entries(changes)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    const result = body();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("the landing page shows one labelled example and offers sign-up only when it is open", () => {
  const closed = render(createElement(Landing, { signupOpen: false }));
  for (const text of [
    "CorraTrade",
    // The first screen says what CorraTrade is and for whom.
    "Strategy testing for forex",
    "Prove",
    "real money.",
    "not a real result",
    "Made-up numbers",
    "not financial advice",
    "Registration opens soon",
    'href="/login"',
    'href="/terms"',
    'href="/privacy"',
  ]) {
    assert.ok(closed.includes(text), text);
  }
  assert.equal(closed.includes('href="/signup"'), false);
  // The real failed validation runs are no longer shown on the home page.
  for (const row of EXAMPLE_RESULTS) assert.equal(closed.includes(row.name), false, row.name);

  const open = render(createElement(Landing, { signupOpen: true }));
  assert.ok(open.includes('href="/signup"'));
  assert.ok(open.includes("Create your free account"));
  assert.equal(open.includes("Registration opens soon"), false);
});

test("the landing page quotes no prices (they live on the pricing page)", () => {
  const html = render(createElement(Landing, { signupOpen: true }));
  assert.doesNotMatch(html, /per month|\$\d|₦\d|subscribe/i);
  assert.doesNotMatch(html, /TradeMind/i);
});

test("every example result matches the saved walk-forward report it came from", () => {
  const files = {
    "Trend pullback": "docs/validation/2026-11-02-trend-pullback.json",
    "Top-down structure": "docs/validation/2026-11-02-top-down-structure.json",
    "50 EMA breakout, swing": "docs/validation/2026-11-02-ema-breakout-swing.json",
    "50 EMA breakout, day": "docs/validation/2026-11-02-ema-breakout-day-eurusd-gbpusd.json",
  };
  assert.equal(EXAMPLE_RESULTS.length, Object.keys(files).length);
  for (const row of EXAMPLE_RESULTS) {
    const saved = JSON.parse(readFileSync(files[row.name], "utf8"));
    const rs = saved.results.flatMap((result) => result.outOfSampleTrades.map((trade) => trade.netR));
    const wins = rs.filter((r) => r > 0);
    const grossWin = wins.reduce((sum, r) => sum + r, 0);
    const grossLoss = Math.abs(rs.filter((r) => r < 0).reduce((sum, r) => sum + r, 0));
    assert.equal(row.trades, rs.length, `${row.name}: trades`);
    assert.equal(row.avgR, Number((rs.reduce((sum, r) => sum + r, 0) / rs.length).toFixed(2)), `${row.name}: average`);
    assert.equal(row.winRatePct, Math.round((wins.length / rs.length) * 100), `${row.name}: win rate`);
    assert.equal(row.profitFactor, Number((grossWin / grossLoss).toFixed(2)), `${row.name}: profit factor`);
    assert.ok(row.avgR < 0, `${row.name} is shown as not passing, so it must not have a positive average`);
  }
});

test("the terms and privacy pages cover the essentials, and the contact line needs an address", () => {
  withEnv({ NEXT_PUBLIC_CONTACT_EMAIL: undefined }, () => {
    const terms = render(createElement(Terms));
    for (const text of ["Terms of Service", "not a broker", "not financial advice", "high risk of loss", "Market data", "18", "as is"]) {
      assert.ok(terms.toLowerCase().includes(text.toLowerCase()), `terms: ${text}`);
    }
    assert.equal(terms.includes("mailto:"), false);
    const privacy = render(createElement(Privacy));
    for (const text of ["Privacy Policy", "hashed", "Resend", "Neon", "Tiingo", "delete", "do not sell"]) {
      assert.ok(privacy.toLowerCase().includes(text.toLowerCase()), `privacy: ${text}`);
    }
    assert.equal(privacy.includes("mailto:"), false);
  });
  withEnv({ NEXT_PUBLIC_CONTACT_EMAIL: "help@corratrade.example" }, () => {
    assert.ok(render(createElement(Terms)).includes('href="mailto:help@corratrade.example"'));
    assert.ok(render(createElement(Privacy)).includes('href="mailto:help@corratrade.example"'));
  });
  withEnv({ NEXT_PUBLIC_CONTACT_EMAIL: "not an address" }, () => {
    assert.equal(render(createElement(Privacy)).includes("mailto:"), false);
  });
  for (const html of [render(createElement(Terms)), render(createElement(Privacy))]) {
    assert.doesNotMatch(html, /TradeMind/i);
    assert.match(html, /Last updated 7 December 2026/);
  }
});

test("signing up requires accepting the terms, and every account screen links to them", () => {
  const signup = render(createElement(SignupForm, { open: true }));
  assert.match(signup, /<input[^>]*name="terms"[^>]*required|<input[^>]*required[^>]*name="terms"/);
  assert.ok(signup.includes('href="/terms"') && signup.includes('href="/privacy"'));
  assert.ok(signup.includes("I am 18 or over"));
  for (const screen of [
    signup,
    render(createElement(SignupForm, { open: false })),
    render(createElement(ForgotPasswordForm)),
    render(createElement(LoginForm, { signupOpen: false })),
  ]) {
    assert.ok(screen.includes('href="/terms"') && screen.includes('href="/privacy"'));
  }
});

const visit = (path, withSession) =>
  proxy(
    new NextRequest(
      `http://localhost${path}`,
      withSession ? { headers: { cookie: `trademind-auth-session=${"x".repeat(43)}` } } : {},
    ),
  );

test("visitors see the landing page and legal pages; signed-in users are sent to the app", () => {
  assert.equal(visit("/").headers.get("location"), null, "a visitor stays on the landing page");
  assert.equal(new URL(visit("/", true).headers.get("location")).pathname, "/overview");
  for (const path of ["/terms", "/privacy", "/robots.txt", "/sitemap.xml", "/login", "/signup"]) {
    assert.equal(visit(path).headers.get("location"), null, path);
  }
  for (const path of ["/overview", "/tester", "/billing", "/settings"]) {
    assert.match(visit(path).headers.get("location") ?? "", /\/login\?next=/, path);
  }
});

test("search engines may read only the public pages", () => {
  withEnv({ NEXT_PUBLIC_SITE_URL: "https://corratrade.example/" }, () => {
    const rules = robots();
    assert.deepEqual(rules.rules[0].allow, ["/", "/pricing", "/terms", "/privacy", "/status"]);
    assert.deepEqual(rules.rules[0].disallow, ["/api/", "/r/"]);
    assert.equal(rules.sitemap, "https://corratrade.example/sitemap.xml");
    assert.deepEqual(
      sitemap().map((entry) => entry.url),
      ["https://corratrade.example/", "https://corratrade.example/pricing", "https://corratrade.example/terms", "https://corratrade.example/privacy", "https://corratrade.example/status"],
    );
  });
});

test("the health check says 503 when the database cannot be reached, and leaks nothing", async () => {
  await withEnv({ DATABASE_URL: undefined }, async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const response = await health();
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: "unavailable" });
      assert.equal(response.headers.get("cache-control"), "no-store");
    } finally {
      console.error = original;
    }
  });
});
