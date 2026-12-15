import { createHash } from "node:crypto";

/** The "previous hash" of the first entry in a chain. */
export const GENESIS_HASH = "0".repeat(64);

/** JSON with sorted keys and no spaces, so the same data always hashes the same. */
export function canonicalJson(value) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("A record cannot hold a number that is not finite.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  throw new Error(`A record cannot hold a ${typeof value}.`);
}

/** The hash that seals one entry to the chain before it. `recordedAt` is an ISO string (millisecond precision). */
export function entryHash({ deploymentId, seq, kind, sourceKey, payload, recordedAt, prevHash }) {
  return createHash("sha256")
    .update(canonicalJson({ d: deploymentId, n: seq, k: kind, s: sourceKey, p: payload, t: recordedAt, prev: prevHash }))
    .digest("hex");
}

/**
 * Checks a deployment's entries, in order. Returns { ok: true, head } or
 * { ok: false, brokenAt, reason } naming the first entry that does not fit.
 */
export function verifyChain(deploymentId, entries) {
  let prev = GENESIS_HASH;
  let expectedSeq = 1;
  for (const entry of entries) {
    if (entry.seq !== expectedSeq) return { ok: false, brokenAt: expectedSeq, reason: `Entry ${expectedSeq} is missing.` };
    if (entry.prevHash !== prev) return { ok: false, brokenAt: entry.seq, reason: `Entry ${entry.seq} does not follow the one before it.` };
    const expected = entryHash({ ...entry, deploymentId, prevHash: prev });
    if (entry.entryHash !== expected) return { ok: false, brokenAt: entry.seq, reason: `Entry ${entry.seq} was changed after it was sealed.` };
    prev = entry.entryHash;
    expectedSeq += 1;
  }
  return { ok: true, head: prev, count: entries.length };
}
