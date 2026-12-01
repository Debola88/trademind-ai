import type { MarketView } from "@/lib/client/use-markets";

const DAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ZONE_NAMES: Record<string, string> = {
  "America/New_York": "New York",
  "Europe/Berlin": "Frankfurt",
  "Europe/London": "London",
  UTC: "UTC",
};

const UNITS: Record<string, string> = {
  "XAU/USD": "oz",
  "XAG/USD": "oz",
  WTI: "barrels",
  BRENT: "barrels",
};

/** "100,000 units", "100 oz", "1 share" — what one lot is. */
export function contractLabel(market: MarketView) {
  const size = market.contractSize.toLocaleString("en-US");
  if (market.assetClass === "fx") return `${size} units`;
  if (market.assetClass === "stock") return market.contractSize === 1 ? "1 share" : `${size} shares`;
  if (market.assetClass === "crypto") return market.contractSize === 1 ? "1 coin" : `${size} coins`;
  if (market.assetClass === "index") return `${size} × index`;
  return `${size} ${UNITS[market.symbol] ?? "units"}`;
}

/** The price step strategies and stops are measured in, named the way traders say it. */
export function pointName(market: MarketView) {
  return market.assetClass === "fx" ? "pip" : "point";
}

/** Value of a one-point move on one lot, in the market's own currency. */
export function pointValueLabel(market: MarketView) {
  const value = market.contractSize * market.pipSize;
  const digits = value >= 1 ? 2 : 4;
  return `${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${market.quoteCurrency}`;
}

export function percentPerYear(bps: number) {
  const value = bps / 100;
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}% / yr`;
}

function dayRange(days: number[]) {
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  if (sorted.length === 7) return "Every day";
  if (sorted.length > 2 && contiguous) return `${DAY_NAMES[sorted[0]]}–${DAY_NAMES[sorted.at(-1)!]}`;
  return sorted.map((day) => DAY_NAMES[day]).join(", ");
}

/** Short, readable trading hours, e.g. "Mon–Fri 09:30–16:00 (New York)". */
export function tradingHoursLines(market: MarketView) {
  const zone = ZONE_NAMES[market.tradingHours.tz] ?? market.tradingHours.tz;
  const sessions = market.tradingHours.sessions;
  if (sessions.length === 1 && sessions[0].days.length === 7 && sessions[0].open === "00:00" && sessions[0].close === "24:00") {
    return ["Open 24 hours, 7 days a week"];
  }
  // Around-the-clock weekday markets read better as one open and one close.
  const first = sessions.find((session) => session.days.includes(7));
  const last = sessions.find((session) => session.days.includes(5) && session.close !== "24:00");
  if (first && last) {
    const lines = [`Sun ${first.open} – Fri ${last.close} (${zone})`];
    const breakSession = sessions.find((session) => session.days.length > 1 && session.open !== "00:00");
    const before = sessions.find((session) => session.days.length > 1 && session.open === "00:00" && session.close !== "24:00");
    if (breakSession && before) lines.push(`Daily break ${before.close}–${breakSession.open}`);
    return lines;
  }
  return sessions.map((session) => `${dayRange(session.days)} ${session.open}–${session.close} (${zone})`);
}

export function formatPrice(market: Pick<MarketView, "priceDecimals">, value: number) {
  return value.toLocaleString("en-US", { minimumFractionDigits: market.priceDecimals, maximumFractionDigits: market.priceDecimals });
}
