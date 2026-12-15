export const GENESIS_HASH: string;
export function canonicalJson(value: unknown): string;
export type LedgerEntryFields = { seq: number; kind: string; sourceKey: string; payload: unknown; recordedAt: string; prevHash: string };
export function entryHash(input: LedgerEntryFields & { deploymentId: string }): string;
export type ChainEntry = LedgerEntryFields & { entryHash: string };
export type ChainCheck = { ok: true; head: string; count: number } | { ok: false; brokenAt: number; reason: string };
export function verifyChain(deploymentId: string, entries: ChainEntry[]): ChainCheck;
