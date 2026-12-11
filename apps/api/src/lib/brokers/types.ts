// The contract every broker adapter implements. The execution service only
// talks to this interface, so adding a broker means one new file in this
// folder plus a line in registry.ts.
//
// Sizes cross this boundary in UNITS of the underlying (currency units,
// ounces, index units, shares, coins). Each adapter converts to its own lot or
// contract size using the specification the broker reports, never a guess.

import type { BrokerId, Instrument } from "@trademind/shared/instruments/registry";

export type { BrokerId };
export type Environment = "practice" | "live";

export type BrokerErrorCode =
  | "auth"
  | "market_closed"
  | "insufficient_margin"
  | "invalid_stops"
  | "invalid_size"
  | "symbol_not_found"
  | "rate_limited"
  | "unavailable"
  | "rejected"
  | "unknown";

/** A broker failure with a code the execution service can act on. */
export class BrokerError extends Error {
  constructor(readonly code: BrokerErrorCode, message: string, readonly retryable = false) {
    super(message);
    this.name = "BrokerError";
  }
}

/** A field on the "Connect a broker" form. */
export type CredentialField = { name: string; label: string; secret: boolean; help: string; optional?: boolean };

export type Connection = {
  environment: Environment;
  accountId: string;
  credentials: Record<string, string>;
  fetch: typeof fetch;
  /**
   * Called when an adapter renews the credentials (for example a refreshed
   * access token) so the new ones are stored. Set by openConnection.
   */
  onCredentialsChanged?: (credentials: Record<string, string>) => Promise<void>;
};

export type BrokerAccount = {
  id: string;
  label: string;
  currency: string;
  balance: number;
  /** Extra settings to store with the credentials for this account (e.g. MetaApi's region). */
  credentials?: Record<string, string>;
};
export type AccountSnapshot = { balance: number; equity: number; currency: string; marginAvailable: number | null };
export type Quote = { bid: number; ask: number; time: string };

export type OrderRequest = {
  brokerSymbol: string;
  instrument: Instrument;
  direction: "BUY" | "SELL";
  units: number;
  stopLoss: number;
  takeProfit: number | null;
  /** Our order intent id, sent where the broker supports client ids. */
  clientOrderId: string;
};

/** A broker symbol that could be a market; rank from brokerSymbolRank (0 = the market's own name). */
export type SymbolCandidate = { symbol: string; rank: number };

export type OrderResult = { orderId: string; positionId: string; fillPrice: number; filledUnits: number };

export type OpenPosition = {
  positionId: string;
  brokerSymbol: string;
  direction: "BUY" | "SELL";
  units: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  unrealizedPnl: number | null;
};

export type ClosedPosition = { closePrice: number | null; realizedPnl: number | null; closedAt: string | null };

export interface BrokerAdapter {
  id: BrokerId;
  name: string;
  /** Plain-English notes for the connect form (account types, costs). */
  description: string;
  environments: Environment[];
  credentialFields: CredentialField[];
  /** Checks the credentials and lists the accounts they can trade. */
  listAccounts(credentials: Record<string, string>, environment: Environment, fetchImpl: typeof fetch): Promise<BrokerAccount[]>;
  account(connection: Connection): Promise<AccountSnapshot>;
  /** The broker's symbol for a registry instrument, or null when it is not offered. */
  resolveSymbol(connection: Connection, instrument: Instrument): Promise<string | null>;
  /**
   * Optional: every broker symbol that could be each market, best first. Used
   * when connecting, so a candidate whose price is far from the market's (a
   * share ticker such as GOLD for gold) is passed over for the next one.
   */
  symbolCandidates?(connection: Connection, instruments: Instrument[]): Promise<Record<string, SymbolCandidate[]>>;
  /** Optional faster path: resolve many markets in one call (registry symbol → broker symbol). */
  resolveSymbols?(connection: Connection, instruments: Instrument[]): Promise<Record<string, string>>;
  quote(connection: Connection, brokerSymbol: string): Promise<Quote>;
  /** A market order with the stop (and target, if any) attached in the same request. */
  placeMarketOrder(connection: Connection, order: OrderRequest): Promise<OrderResult>;
  closePosition(connection: Connection, positionId: string, brokerSymbol: string): Promise<{ closePrice: number | null }>;
  listOpenPositions(connection: Connection): Promise<OpenPosition[]>;
  /** Final details of a position that is no longer open, when the broker can say. */
  closedPosition(connection: Connection, positionId: string): Promise<ClosedPosition | null>;
}

/** Maps an HTTP status to an error code; body text is shortened and never echoes secrets. */
export function httpError(broker: string, status: number, detail: string, secrets: string[] = []): BrokerError {
  let message = detail.slice(0, 240);
  for (const secret of secrets) if (secret) message = message.split(secret).join("[redacted]");
  const text = `${broker} answered HTTP ${status}${message ? `: ${message}` : ""}`;
  if (status === 401 || status === 403) return new BrokerError("auth", text);
  if (status === 429) return new BrokerError("rate_limited", text, true);
  if (status >= 500) return new BrokerError("unavailable", text, true);
  return new BrokerError("rejected", text);
}

/**
 * A price at a market's precision. Strategy levels are calculated values
 * (1.0894587634); brokers accept only the decimals the market is quoted in.
 */
export function roundPrice(value: number, decimals: number) {
  const places = Number.isInteger(decimals) && decimals >= 0 && decimals <= 10 ? decimals : 5;
  return Number(value.toFixed(places));
}

/** Rounds a size down to a broker's step, never up, so risk is never exceeded. */
export function roundDownToStep(value: number, step: number) {
  if (!(step > 0)) return value;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number((Math.floor(value / step + 1e-9) * step).toFixed(decimals));
}
