const SYMBOLS: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", NGN: "₦", JPY: "¥", AUD: "A$", CAD: "C$", CHF: "CHF " };

/** A signed amount with its currency's symbol where there is one: +$12.50, −£760.76, +CHF 4.00. */
export function formatMoney(value: number, currency = "USD", options: { sign?: boolean } = {}) {
  const sign = options.sign === false ? (value < 0 ? "−" : "") : value > 0 ? "+" : value < 0 ? "−" : "";
  const symbol = SYMBOLS[currency.toUpperCase()] ?? `${currency.toUpperCase()} `;
  return `${sign}${symbol}${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
