import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ForgotPasswordForm from "../apps/web/src/components/auth/forgot-password-form.tsx";
import LoginForm from "../apps/web/src/components/auth/login-form.tsx";
import ResetPasswordForm from "../apps/web/src/components/auth/reset-password-form.tsx";
import SignupForm from "../apps/web/src/components/auth/signup-form.tsx";
import VerifyEmailPanel from "../apps/web/src/components/auth/verify-email-panel.tsx";
import LoginPage from "../apps/web/src/app/login/page.tsx";
import SignupPage from "../apps/web/src/app/signup/page.tsx";
import { metadata as verifyMetadata } from "../apps/web/src/app/verify-email/page.tsx";
import { metadata as resetMetadata } from "../apps/web/src/app/reset-password/page.tsx";
import { passwordFormProblem, tokenFromSearch } from "../apps/web/src/lib/auth/password-form.ts";

const render = (element) => renderToStaticMarkup(element);
const VALID_TOKEN = "A".repeat(43);

function withEnv(value, body) {
  const previous = process.env.PUBLIC_SIGNUP_ENABLED;
  if (value === undefined) delete process.env.PUBLIC_SIGNUP_ENABLED;
  else process.env.PUBLIC_SIGNUP_ENABLED = value;
  try {
    return body();
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_SIGNUP_ENABLED;
    else process.env.PUBLIC_SIGNUP_ENABLED = previous;
  }
}

test("password form checks give a clear message for each problem", () => {
  assert.equal(passwordFormProblem("correct horse battery", "correct horse battery"), null);
  assert.match(passwordFormProblem("short", "short"), /at least 12/);
  assert.match(passwordFormProblem("x".repeat(257), "x".repeat(257)), /at most 256/);
  assert.match(passwordFormProblem("correct horse battery", "something else entirely"), /do not match/);
  assert.match(passwordFormProblem("Ada@Example.com", "Ada@Example.com", " ada@example.com "), /cannot be your email/);
});

test("only a well-formed token is read from a link", () => {
  assert.equal(tokenFromSearch(`?token=${VALID_TOKEN}`), VALID_TOKEN);
  assert.equal(tokenFromSearch(`token=${VALID_TOKEN}`), VALID_TOKEN);
  for (const bad of ["", "?token=", "?token=short", `?token=${VALID_TOKEN}x`, "?other=1", `?token=${"A".repeat(42)}!`]) {
    assert.equal(tokenFromSearch(bad), null, bad);
  }
});

test("the sign-up form shows its fields and the educational disclaimer when open", () => {
  const html = render(createElement(SignupForm, { open: true }));
  for (const text of ["Create your account", "Email address", "Confirm password", "Create account", "not predictions or financial advice", "Already have an account?"]) {
    assert.ok(html.includes(text), text);
  }
  assert.equal(html.includes('autoComplete="new-password"') || html.includes('autocomplete="new-password"'), true);
});

test("the sign-up form says it is closed, with no form, when sign-ups are not open", () => {
  const html = render(createElement(SignupForm, { open: false }));
  assert.ok(html.includes("Sign-ups are not open yet"));
  assert.equal(html.includes("<form"), false);
  assert.equal(html.includes('type="password"'), false);
  assert.ok(html.includes('href="/login"'));
});

test("the sign-up and login pages follow the PUBLIC_SIGNUP_ENABLED switch", () => {
  withEnv(undefined, () => {
    assert.ok(render(SignupPage()).includes("Sign-ups are not open yet"));
    assert.equal(render(LoginPage()).includes("/signup"), false);
  });
  withEnv("false", () => {
    assert.ok(render(SignupPage()).includes("Sign-ups are not open yet"));
  });
  withEnv("true", () => {
    assert.ok(render(SignupPage()).includes("Create your account"));
    assert.ok(render(LoginPage()).includes('href="/signup"'));
  });
});

test("the login form links to password reset and keeps the invite-only note when sign-up is closed", () => {
  const closed = render(createElement(LoginForm, { signupOpen: false }));
  assert.ok(closed.includes('href="/forgot-password"'));
  assert.ok(closed.includes("Forgot password?"));
  assert.ok(closed.includes("Accounts are provisioned by your workspace administrator."));
  assert.equal(closed.includes('href="/signup"'), false);
  assert.equal(closed.includes("Contact your administrator"), false);

  const open = render(createElement(LoginForm, { signupOpen: true }));
  assert.ok(open.includes("Create an account"));
  assert.equal(open.includes("Accounts are provisioned"), false);
  // Nothing about confirming an email appears until a sign-in actually fails that way.
  assert.equal(open.includes("Send me a new confirmation email"), false);
});

test("the reset-request page asks for an email and promises nothing about whether it exists", () => {
  const html = render(createElement(ForgotPasswordForm));
  assert.ok(html.includes("Reset your password"));
  assert.ok(html.includes("Send reset link"));
  assert.ok(html.includes('type="email"'));
});

test("the new-password page starts in a loading state until the link has been read", () => {
  const html = render(createElement(ResetPasswordForm));
  assert.ok(html.includes("Choose a new password"));
  assert.ok(html.includes("New password") && html.includes("Confirm new password"));
  // The button is disabled until the token has been read in the browser.
  assert.match(html, /<button[^>]*disabled[^>]*type="submit"|<button[^>]*type="submit"[^>]*disabled/);
  assert.ok(html.includes("Loading…"));
});

test("the confirmation page never confirms by itself", () => {
  const html = render(createElement(VerifyEmailPanel));
  assert.ok(html.includes("Confirm your email"));
  // Confirmation only ever happens from a button press; nothing renders as already done.
  assert.equal(html.includes("Email confirmed"), false);
});

test("pages that carry a one-time secret stay out of search results and referrers", () => {
  for (const metadata of [verifyMetadata, resetMetadata]) {
    assert.equal(metadata.referrer, "no-referrer");
    assert.deepEqual(metadata.robots, { index: false, follow: false });
  }
});
