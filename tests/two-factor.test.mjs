import assert from "node:assert/strict";
import test from "node:test";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  otpauthUri,
  timeStep,
  totpCode,
  verifyTotp,
} from "../apps/api/src/lib/two-factor/totp.ts";
import { disableFlow, enableFlow, setupFlow, signInCodeFlow } from "../apps/web/src/lib/server/two-factor-flows.ts";

// RFC 6238 appendix B: the ASCII secret "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

test("codes match the RFC 6238 SHA-1 test vectors", () => {
  assert.equal(RFC_SECRET, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  // The RFC lists 8-digit values; the last 6 digits are the 6-digit code.
  assert.equal(totpCode(RFC_SECRET, timeStep(new Date(59_000))), "287082");
  assert.equal(totpCode(RFC_SECRET, timeStep(new Date(1_111_111_109_000))), "081804");
  assert.equal(totpCode(RFC_SECRET, timeStep(new Date(2_000_000_000_000))), "279037");
});

test("base32 round-trips arbitrary bytes", () => {
  const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 7]);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
});

test("a code is accepted one step either side, but not further", () => {
  const now = new Date("2026-11-27T12:00:15Z");
  const step = timeStep(now);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now), step - 1);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now), step + 1);
  assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now), null);
});

test("a code cannot be used twice", () => {
  const now = new Date("2026-11-27T12:00:15Z");
  const step = timeStep(now);
  const code = totpCode(RFC_SECRET, step);
  assert.equal(verifyTotp(RFC_SECRET, code, now, null), step);
  assert.equal(verifyTotp(RFC_SECRET, code, now, step), null);
});

test("malformed codes are rejected without throwing", () => {
  assert.equal(verifyTotp(RFC_SECRET, "12345", new Date()), null);
  assert.equal(verifyTotp(RFC_SECRET, "abcdef", new Date()), null);
});

test("backup codes are unique and readable", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  codes.forEach((code) => assert.match(code, /^[A-Z2-7]{4}-[A-Z2-7]{4}$/));
});

test("the otpauth link names the issuer and account", () => {
  const uri = otpauthUri({ secret: "ABC", accountName: "trader@example.com", issuer: "CorraTrade" });
  assert.match(uri, /^otpauth:\/\/totp\/CorraTrade%3Atrader%40example\.com\?/);
  assert.match(uri, /issuer=CorraTrade/);
});

// ---------------------------------------------------------------- flows

const user = { id: "u1", email: "trader@example.com" };

function deps(overrides = {}) {
  return {
    now: () => new Date("2026-11-27T12:00:00Z"),
    getStatus: async () => ({ enabled: false, enabledAt: null, recoveryCodesLeft: 0 }),
    beginEnrollment: async () => ({ secret: "JBSWY3DPEHPK3PXP" }),
    confirmEnrollment: async () => ({ recoveryCodes: ["AAAA-BBBB"] }),
    disable: async () => {},
    verifySecondFactor: async () => "totp",
    useChallenge: async () => ({ userId: "u1", remember: true }),
    passwordMatches: async () => true,
    ...overrides,
  };
}

test("setup returns a secret and an otpauth link, but not when already on", async () => {
  const result = await setupFlow(user, deps());
  assert.equal(result.status, 200);
  assert.match(result.body.otpauthUri, /secret=JBSWY3DPEHPK3PXP/);
  const already = await setupFlow(user, deps({ getStatus: async () => ({ enabled: true, enabledAt: null, recoveryCodesLeft: 10 }) }));
  assert.equal(already.status, 409);
});

test("enabling needs a 6-digit code that matches", async () => {
  assert.equal((await enableFlow(user, { code: "12" }, deps())).status, 400);
  assert.equal((await enableFlow(user, { code: "123456" }, deps({ confirmEnrollment: async () => null }))).status, 400);
  const ok = await enableFlow(user, { code: "123456" }, deps());
  assert.deepEqual(ok.body.recoveryCodes, ["AAAA-BBBB"]);
});

test("turning off needs both the password and a current code", async () => {
  let disabled = false;
  const tracking = { disable: async () => { disabled = true; } };
  assert.equal((await disableFlow(user, { password: "x", code: "1" }, deps({ ...tracking, passwordMatches: async () => false }))).status, 400);
  assert.equal((await disableFlow(user, { password: "x", code: "1" }, deps({ ...tracking, verifySecondFactor: async () => null }))).status, 400);
  assert.equal(disabled, false);
  assert.equal((await disableFlow(user, { password: "x", code: "123456" }, deps(tracking))).status, 200);
  assert.equal(disabled, true);
});

test("the sign-in code step reports an expired challenge distinctly", async () => {
  const expired = await signInCodeFlow("t", { code: "123456" }, deps({ useChallenge: async () => null }));
  assert.equal(expired.body.code, "CHALLENGE_EXPIRED");
  assert.equal(expired.signIn, undefined);
});

test("a wrong code does not sign in; a right one returns who to sign in", async () => {
  const wrong = await signInCodeFlow("t", { code: "000000" }, deps({ verifySecondFactor: async () => null }));
  assert.equal(wrong.status, 400);
  assert.equal(wrong.signIn, undefined);
  const right = await signInCodeFlow("t", { code: "123456" }, deps());
  assert.deepEqual(right.signIn, { userId: "u1", remember: true });
});
