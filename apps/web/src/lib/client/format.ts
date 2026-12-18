// Number and time formatting shared by the trading pages. Signs are always
// shown so gains and losses never rely on colour alone.

export function signedMoney(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function signedR(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}R`;
}

export function ratio(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined) return "–";
  if (!Number.isFinite(value)) return "∞";
  return value.toFixed(digits);
}

/** "3 min ago", "5 h ago", "12 Nov" — compact and unambiguous. */
export function relativeTime(iso: string | null, now = Date.now()) {
  if (!iso) return "Never";
  const ms = now - Date.parse(iso);
  if (ms < 60_000) return "Just now";
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function dateTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** A price with the market's own number of decimals. */
export function price(value: number | null | undefined, decimals: number) {
  if (value === null || value === undefined) return "–";
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** "9 Dec 2026": one unambiguous date format, the same for every visitor (not the browser's 12/9/2026). */
export function formatDate(iso: string | number | Date) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "9 Dec 2026, 14:05". */
export function formatDateTime(iso: string | number | Date) {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
