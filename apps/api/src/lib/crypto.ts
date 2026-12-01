// Encryption for secrets we must be able to read back, such as broker API
// tokens. Passwords are never stored this way; they are hashed (auth-password).
//
// Format: "enc1.<keyId>.<iv>.<tag>.<ciphertext>", all base64url. The key id is
// stored inside the value, so keys can be rotated: new values use the current
// key and old values still decrypt with a previous key until re-encrypted.
//
// Every call takes a `context` string (for example "broker:<connectionId>")
// that is bound to the ciphertext as additional authenticated data. A value
// copied into another row therefore fails to decrypt instead of being accepted.
//
// Environment:
//   APP_ENCRYPTION_KEY            32 random bytes, base64 (openssl rand -base64 32)
//   APP_ENCRYPTION_KEY_ID         short id for that key, default "k1"
//   APP_ENCRYPTION_PREVIOUS_KEYS  optional "k0:<base64>,k-1:<base64>" for rotation

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "enc1";
const KEY_ID_PATTERN = /^[a-z0-9-]{1,16}$/i;

export class EncryptionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EncryptionConfigError";
  }
}

export type Keyring = { currentId: string; keys: Map<string, Buffer> };

function decodeKey(id: string, base64: string): Buffer {
  if (!KEY_ID_PATTERN.test(id)) throw new EncryptionConfigError(`Encryption key id "${id}" is not valid.`);
  const key = Buffer.from(base64.trim(), "base64");
  if (key.length !== 32) {
    throw new EncryptionConfigError(`Encryption key "${id}" must be 32 bytes (base64 of openssl rand -base64 32).`);
  }
  return key;
}

export function keyringFromEnv(env: NodeJS.ProcessEnv = process.env): Keyring {
  const current = env.APP_ENCRYPTION_KEY;
  if (!current) throw new EncryptionConfigError("APP_ENCRYPTION_KEY is not set.");
  const currentId = env.APP_ENCRYPTION_KEY_ID?.trim() || "k1";
  const keys = new Map([[currentId, decodeKey(currentId, current)]]);
  for (const entry of (env.APP_ENCRYPTION_PREVIOUS_KEYS ?? "").split(",").map((part) => part.trim()).filter(Boolean)) {
    const separator = entry.indexOf(":");
    if (separator < 1) throw new EncryptionConfigError("APP_ENCRYPTION_PREVIOUS_KEYS entries must look like id:base64.");
    const id = entry.slice(0, separator);
    if (keys.has(id)) throw new EncryptionConfigError(`Encryption key id "${id}" is listed twice.`);
    keys.set(id, decodeKey(id, entry.slice(separator + 1)));
  }
  return { currentId, keys };
}

export function encryptSecret(plaintext: string, context: string, keyring: Keyring = keyringFromEnv()): string {
  const key = keyring.keys.get(keyring.currentId)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [PREFIX, keyring.currentId, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(value: string, context: string, keyring: Keyring = keyringFromEnv()): string {
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== PREFIX) throw new Error("Encrypted value has an unknown format.");
  const [, keyId, iv, tag, ciphertext] = parts;
  const key = keyring.keys.get(keyId);
  if (!key) throw new EncryptionConfigError(`Encryption key "${keyId}" is not configured; it may have been rotated out.`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

/** True when the value was encrypted with a key other than the current one. */
export function needsReencryption(value: string, keyring: Keyring = keyringFromEnv()): boolean {
  return value.split(".")[1] !== keyring.currentId;
}
