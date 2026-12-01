// Whether a signal may be loaded into a paper order at the price the user
// will actually get. Returns the reason it may not, or null.

import { isCurrentQuoteFresh, validateActualEntryPrice } from "@trademind/shared/trade-plan-window";
import type { Signal } from "@trademind/shared/trademind-types";

export function paperOrderProblem(signal: Signal, actualEntry: number, quoteTimestamp: string, nowMs: number): string | null {
  if (signal.direction === "WAIT") return "This setup is waiting for confirmation and cannot be accepted yet.";
  if (signal.dataFreshness?.status !== "FRESH") return "Daily or entry-timeframe strategy data is stale. Refresh before accepting this setup.";
  if (!isCurrentQuoteFresh(quoteTimestamp, nowMs)) return "The Tiingo quote is unavailable or older than 60 seconds. Refresh the quote before continuing.";

  const entryValidation = validateActualEntryPrice({
    direction: signal.direction,
    actualEntry,
    entryMin: signal.entryMin ?? Number.NaN,
    entryMax: signal.entryMax ?? Number.NaN,
    stopLoss: signal.stop,
    takeProfit: signal.target,
  });
  if (!entryValidation.valid) return entryValidation.reason;

  const validFrom = signal.validFrom ? Date.parse(signal.validFrom) : NaN;
  const validUntil = signal.validUntil ? Date.parse(signal.validUntil) : NaN;
  if (
    !Number.isFinite(validFrom) ||
    !Number.isFinite(validUntil) ||
    nowMs < validFrom ||
    nowMs >= validUntil ||
    ["MISSED", "INVALIDATED", "EXPIRED"].includes(signal.entryStatus ?? "")
  ) {
    return "This setup is outside its valid entry window or has already been invalidated. Wait for a new setup.";
  }

  const levels = [signal.entry, signal.stop, signal.target];
  if (!levels.every(Number.isFinite) || levels.some((level) => level <= 0)) {
    return "This signal is missing valid order levels. Refresh the market data and try again.";
  }
  return null;
}
