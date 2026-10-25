import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "../apps/api/src/lib/auth-password.mjs";

test("passwords are scrypt-hashed and verified without storing plaintext", async () => {
  const password = "correct horse battery staple";
  const encoded = await hashPassword(password);
  assert.match(encoded, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(encoded.includes(password), false);
  assert.equal(await verifyPassword(password, encoded), true);
  assert.equal(await verifyPassword("wrong password", encoded), false);
});

test("password verification rejects malformed or unsupported hashes", async () => {
  assert.equal(await verifyPassword("password", "invalid"), false);
  assert.equal(
    await verifyPassword("password", "scrypt$999999$8$1$00000000000000000000000000000000$00"),
    false,
  );
});
