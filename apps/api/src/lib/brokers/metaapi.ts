// MetaTrader 4 and 5 through MetaApi (metaapi.cloud), which reaches most
// retail brokers (Exness, IC Markets, Pepperstone, HFM, FXTM …). The user adds
// their MT account to MetaApi and connects here with a MetaApi token.
// Lot sizes differ between MT brokers, so every size uses the symbol's own
// contract specification. https://metaapi.cloud/docs/client/

import { brokerSymbolRank, type Instrument } from "@trademind/shared/instruments/registry";
import { BrokerError, httpError, roundDownToStep, type BrokerAdapter, type Connection, type SymbolCandidate } from "./types";

export const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";
export const clientHost = (region: string) => `https://mt-client-api-v1.${region}.agiliumtrade.ai`;

/** The site's own MetaApi token, for accounts CorraTrade adds for traders (see metaapi-managed.ts). */
export function platformMetaApiToken() {
  return process.env.METAAPI_TOKEN?.trim() || null;
}

/**
 * The token for a connection: the trader's own, or for a platform-managed
 * account the site's, read at call time so it is never stored per connection.
 */
export function tokenFor(credentials: Record<string, string>) {
  if (credentials.managed !== "1") return credentials.token;
  const token = platformMetaApiToken();
  if (!token) throw new BrokerError("unavailable", "MetaTrader login connections are switched off on this site right now.", true);
  return token;
}

type Specification = { symbol: string; contractSize: number; minVolume: number; maxVolume: number; volumeStep: number; digits: number };

export async function call<T>(fetchImpl: typeof fetch, token: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: init.method ?? "GET",
      headers: { "auth-token": token, "content-type": "application/json", accept: "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new BrokerError("unavailable", "MetaApi could not be reached.", true);
  }
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw httpError("MetaApi", response.status, body.message ?? "", [token]);
  return body;
}

const base = (connection: Connection) =>
  `${clientHost(connection.credentials.region || "new-york")}/users/current/accounts/${encodeURIComponent(connection.accountId)}`;

/** Reads of a just-opened position; injectable so tests do not wait. */
export const positionTiming = { delayMs: 700, attempts: 4 };

const specs = new WeakMap<object, Map<string, Promise<Specification>>>();
function specification(connection: Connection, symbol: string) {
  if (!specs.has(connection)) specs.set(connection, new Map());
  const cache = specs.get(connection)!;
  if (!cache.has(symbol)) {
    cache.set(symbol, call<Specification>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols/${encodeURIComponent(symbol)}/specification`));
  }
  return cache.get(symbol)!;
}

const RETCODES: Record<string, { code: BrokerError["code"]; text: string }> = {
  TRADE_RETCODE_NO_MONEY: { code: "insufficient_margin", text: "There is not enough free margin." },
  TRADE_RETCODE_MARKET_CLOSED: { code: "market_closed", text: "The market is closed." },
  TRADE_RETCODE_INVALID_STOPS: { code: "invalid_stops", text: "The broker rejected the stop or target level." },
  TRADE_RETCODE_INVALID_VOLUME: { code: "invalid_size", text: "The broker rejected the position size." },
  TRADE_RETCODE_TRADE_DISABLED: { code: "rejected", text: "Trading is disabled for this symbol or account." },
};

type TradeResult = { numericCode: number; stringCode: string; message?: string; orderId?: string; positionId?: string };

function checkTrade(result: TradeResult) {
  if (result.stringCode === "TRADE_RETCODE_DONE" || result.stringCode === "TRADE_RETCODE_PLACED") return;
  const known = RETCODES[result.stringCode];
  throw new BrokerError(known?.code ?? "rejected", known ? `${known.text} (${result.stringCode})` : `The broker rejected the trade: ${result.message ?? result.stringCode}.`);
}

/**
 * Cent accounts (Exness, FBS, HFM, RoboForex …) keep the balance in cents of a
 * currency. Orders are sized from the balance in a real currency, so these
 * accounts are refused rather than traded at a hundred times the intended risk.
 */
export const isCentCurrency = (currency: string) => /^(USC|EUC|GBC)$/i.test(currency.trim());

/** For each market, the broker symbols that could be it, best first (own name, then aliases; shorter first). */
function rankedCandidates(symbols: string[], instruments: Instrument[]) {
  const result: Record<string, SymbolCandidate[]> = {};
  for (const instrument of instruments) {
    const ranked = symbols
      .map((symbol) => ({ symbol, rank: brokerSymbolRank(instrument, symbol) }))
      .filter((item): item is SymbolCandidate => item.rank !== null)
      .sort((a, b) => a.rank - b.rank || a.symbol.length - b.symbol.length);
    if (ranked.length > 0) result[instrument.symbol] = ranked.slice(0, 5);
  }
  return result;
}

export const metaapi: BrokerAdapter = {
  id: "metaapi",
  name: "MetaTrader 4 / 5",
  description: "Most MT4 and MT5 brokers, through MetaApi. Add your MT account at metaapi.cloud, then connect with a MetaApi token. MetaApi charges for hosted accounts.",
  environments: ["practice", "live"],
  credentialFields: [
    { name: "token", label: "MetaApi token", secret: true, help: "metaapi.cloud → API access → generate a token with trading access to your account." },
    { name: "region", label: "Account region", secret: false, optional: true, help: "Shown on the account in MetaApi, e.g. new-york or london. Leave blank to detect it." },
  ],

  async listAccounts(credentials, environment, fetchImpl) {
    const accounts = await call<Array<{ _id: string; name: string; login: string; server: string; region?: string; type?: string }>>(
      fetchImpl, credentials.token, `${PROVISIONING}/users/current/accounts`,
    );
    const result = [];
    let centAccounts = 0;
    for (const account of accounts) {
      const region = credentials.region || account.region || "new-york";
      try {
        const info = await call<{ balance: number; currency: string; type?: string }>(
          fetchImpl, credentials.token, `${clientHost(region)}/users/current/accounts/${account._id}/account-information`,
        );
        // Never let a practice connection point at a real-money account (or the reverse).
        const isDemo = info.type === "ACCOUNT_TRADE_MODE_DEMO" || info.type === "ACCOUNT_TRADE_MODE_CONTEST";
        if ((environment === "practice") !== isDemo) continue;
        if (isCentCurrency(info.currency)) {
          centAccounts += 1;
          continue;
        }
        result.push({ id: account._id, label: `${account.name} (${account.login} · ${account.server})`, currency: info.currency, balance: info.balance, credentials: { region } });
      } catch {
        // Undeployed or disconnected accounts cannot be traded; skip them.
      }
    }
    if (result.length === 0 && centAccounts > 0) {
      throw new BrokerError(
        "rejected",
        "Only cent accounts (balance in USC) were found. Orders are sized in a real currency, so cent accounts can't be used. Add a standard, raw or zero-spread account to MetaApi instead.",
      );
    }
    return result;
  },

  async account(connection) {
    const info = await call<{ balance: number; equity: number; currency: string; freeMargin: number }>(
      connection.fetch, tokenFor(connection.credentials), `${base(connection)}/account-information`,
    );
    return { balance: info.balance, equity: info.equity, currency: info.currency, marginAvailable: info.freeMargin };
  },

  async resolveSymbol(connection, instrument) {
    const symbols = await call<string[]>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols`);
    return rankedCandidates(symbols, [instrument])[instrument.symbol]?.[0]?.symbol ?? null;
  },

  async resolveSymbols(connection, instruments) {
    const symbols = await call<string[]>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols`);
    const ranked = rankedCandidates(symbols, instruments);
    return Object.fromEntries(Object.entries(ranked).map(([market, list]) => [market, list[0].symbol]));
  },

  async symbolCandidates(connection, instruments) {
    const symbols = await call<string[]>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols`);
    return rankedCandidates(symbols, instruments);
  },

  async quote(connection, symbol) {
    const price = await call<{ bid: number; ask: number; time: string }>(
      connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols/${encodeURIComponent(symbol)}/current-price`,
    );
    if (!(price.bid > 0) || !(price.ask >= price.bid)) throw new BrokerError("unavailable", `No usable price for ${symbol}.`, true);
    return { bid: price.bid, ask: price.ask, time: price.time };
  },

  async placeMarketOrder(connection, order) {
    const spec = await specification(connection, order.brokerSymbol);
    const volume = Math.min(roundDownToStep(order.units / spec.contractSize, spec.volumeStep), spec.maxVolume);
    if (!(volume >= spec.minVolume)) {
      throw new BrokerError("invalid_size", `The position is below this broker's minimum of ${spec.minVolume} lots for ${order.brokerSymbol}.`);
    }
    const round = (value: number) => Number(value.toFixed(spec.digits));
    const result = await call<TradeResult>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/trade`, {
      method: "POST",
      body: {
        actionType: order.direction === "BUY" ? "ORDER_TYPE_BUY" : "ORDER_TYPE_SELL",
        symbol: order.brokerSymbol,
        volume,
        stopLoss: round(order.stopLoss),
        ...(order.takeProfit !== null ? { takeProfit: round(order.takeProfit) } : {}),
        comment: "corratrade",
        clientId: order.clientOrderId.replace(/-/g, "").slice(0, 26),
      },
    });
    checkTrade(result);
    const positionId = result.positionId ?? result.orderId;
    if (!positionId) throw new BrokerError("rejected", "The broker accepted the trade without a position id.");
    // The trade is done at this point. The position can take a moment to appear,
    // so it is read a few times; failing here would report a live trade as failed.
    let position: { openPrice: number; volume: number } | null = null;
    for (let attempt = 1; attempt <= positionTiming.attempts && !position; attempt += 1) {
      position = await call<{ openPrice: number; volume: number }>(
        connection.fetch, tokenFor(connection.credentials), `${base(connection)}/positions/${encodeURIComponent(positionId)}`,
      ).catch(() => null);
      if (!position && attempt < positionTiming.attempts) await new Promise((resolve) => setTimeout(resolve, positionTiming.delayMs));
    }
    if (!position) {
      // Still not visible: record the trade from what was sent, at the current price.
      // The reconcile job reads the real figures when it closes.
      const price = await call<{ bid: number; ask: number }>(
        connection.fetch, tokenFor(connection.credentials), `${base(connection)}/symbols/${encodeURIComponent(order.brokerSymbol)}/current-price`,
      ).catch(() => null);
      return {
        orderId: result.orderId ?? positionId,
        positionId,
        fillPrice: price ? (order.direction === "BUY" ? price.ask : price.bid) : NaN,
        filledUnits: volume * spec.contractSize,
      };
    }
    return { orderId: result.orderId ?? positionId, positionId, fillPrice: position.openPrice, filledUnits: position.volume * spec.contractSize };
  },

  async closePosition(connection, positionId) {
    const result = await call<TradeResult>(connection.fetch, tokenFor(connection.credentials), `${base(connection)}/trade`, {
      method: "POST",
      body: { actionType: "POSITION_CLOSE_ID", positionId },
    });
    checkTrade(result);
    return { closePrice: null };
  },

  async listOpenPositions(connection) {
    const positions = await call<Array<{ id: string; symbol: string; type: string; volume: number; openPrice: number; stopLoss?: number; takeProfit?: number; profit?: number }>>(
      connection.fetch, tokenFor(connection.credentials), `${base(connection)}/positions`,
    );
    return Promise.all(
      positions.map(async (position) => {
        const spec = await specification(connection, position.symbol).catch(() => null);
        return {
          positionId: position.id,
          brokerSymbol: position.symbol,
          direction: position.type === "POSITION_TYPE_SELL" ? ("SELL" as const) : ("BUY" as const),
          units: position.volume * (spec?.contractSize ?? 1),
          entryPrice: position.openPrice,
          stopLoss: position.stopLoss ?? null,
          takeProfit: position.takeProfit ?? null,
          unrealizedPnl: position.profit ?? null,
        };
      }),
    );
  },

  async closedPosition(connection, positionId) {
    const deals = await call<Array<{ entryType?: string; price?: number; profit?: number; swap?: number; commission?: number; time?: string }>>(
      connection.fetch, tokenFor(connection.credentials), `${base(connection)}/history-deals/position/${encodeURIComponent(positionId)}`,
    );
    const exit = deals.filter((deal) => deal.entryType === "DEAL_ENTRY_OUT" || deal.entryType === "DEAL_ENTRY_OUT_BY").at(-1);
    if (!exit) return null;
    const realized = deals.reduce((sum, deal) => sum + (deal.profit ?? 0) + (deal.swap ?? 0) + (deal.commission ?? 0), 0);
    return { closePrice: exit.price ?? null, realizedPnl: realized, closedAt: exit.time ?? null };
  },
};
