// What the public pricing page shows. These are display figures only: what a
// customer is actually charged is set in the Stripe and Paystack dashboards
// (see .env.example), so change the two together.

export const PRO_PRICE = {
  usd: { month: 19, year: 190 },
  ngn: { month: 15_000, year: 150_000 },
} as const;

export type Currency = keyof typeof PRO_PRICE;
export type Interval = "month" | "year";

export function formatPrice(currency: Currency, amount: number) {
  return new Intl.NumberFormat(currency === "usd" ? "en-US" : "en-NG", {
    style: "currency",
    currency: currency === "usd" ? "USD" : "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Whole months the yearly price saves compared with paying monthly. */
export function yearlySavingMonths(currency: Currency) {
  const { month, year } = PRO_PRICE[currency];
  return Math.round(((month * 12 - year) / month) * 10) / 10;
}
