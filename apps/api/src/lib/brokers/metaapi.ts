// MetaTrader 4 and 5 through MetaApi (metaapi.cloud), which reaches most
// retail brokers (Exness, IC Markets, Pepperstone, HFM, FXTM …). The user adds
// their MT account to MetaApi and connects here with a MetaApi token.
// Lot sizes differ between MT brokers, so every size uses the symbol's own
// contract specification. https://metaapi.cloud/docs/client/

import { matchBrokerSymbol } from "@trademind/shared/instruments/registry";
import { BrokerError, httpError, roundDownToStep, type BrokerAdapter, type Connection } from "./types";

const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";
const clientHost = (region: string) => `https://mt-client-api-v1.${region}.agiliumtrade.ai`;

type Specification = { symbol: string; contractSize: number; minVolume: number; maxVolume: number; volumeStep: number; digits: number };

async function call<T>(fetchImpl: typeof fetch, token: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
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

const specs = new WeakMap<object, Map<string, Promise<Specification>>>();
function specification(connection: Connection, symbol: string) {
  if (!specs.has(connection)) specs.set(connection, new Map());
  const cache = specs.get(connection)!;
  if (!cache.has(symbol)) {
    cache.set(symbol, call<Specification>(connection.fetch, connection.credentials.token, `${base(connection)}/symbols/${encodeURIComponent(symbol)}/specification`));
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
    for (const account of accounts) {
      const region = credentials.region || account.region || "new-york";
      try {
        const info = await call<{ balance: number; currency: string; type?: string }>(
          fetchImpl, credentials.token, `${clientHost(region)}/users/current/accounts/${account._id}/account-information`,
        );
        // Never let a practice connection point at a real-money account (or the reverse).
        const isDemo = info.type === "ACCOUNT_TRADE_MODE_DEMO" || info.type === "ACCOUNT_TRADE_MODE_CONTEST";
        if ((environment === "practice") !== isDemo) continue;
        result.push({ id: account._id, label: `${account.name} (${account.login} · ${account.server})`, currency: info.currency, balance: info.balance, credentials: { region } });
      } catch {
        // Undeployed or disconnected accounts cannot be traded; skip them.
      }
    }
    return result;
  },

  async account(connection) {
    const info = await call<{ balance: number; equity: number; currency: string; freeMargin: number }>(
      connection.fetch, connection.credentials.token, `${base(connection)}/account-information`,
    );
    return { balance: info.balance, equity: info.equity, currency: info.currency, marginAvailable: info.freeMargin };
  },

  async resolveSymbol(connection, instrument) {
    const symbols = await call<string[]>(connection.fetch, connection.credentials.token, `${base(connection)}/symbols`);
    // Prefer an exact name, then the broker's suffixed variants (EURUSD.r, XAUUSDm).
    const matches = symbols.filter((symbol) => matchBrokerSymbol("metaapi", symbol)?.symbol === instrument.symbol);
    return matches.sort((a, b) => a.length - b.length)[0] ?? null;
  },

  async resolveSymbols(connection, instruments) {
    const symbols = await call<string[]>(connection.fetch, connection.credentials.token, `${base(connection)}/symbols`);
    const map: Record<string, string> = {};
    for (const instrument of instruments) {
      const matches = symbols.filter((symbol) => matchBrokerSymbol("metaapi", symbol)?.symbol === instrument.symbol);
      const best = matches.sort((a, b) => a.length - b.length)[0];
      if (best) map[instrument.symbol] = best;
    }
    return map;
  },

  async quote(connection, symbol) {
    const price = await call<{ bid: number; ask: number; time: string }>(
      connection.fetch, connection.credentials.token, `${base(connection)}/symbols/${encodeURIComponent(symbol)}/current-price`,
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
    const result = await call<TradeResult>(connection.fetch, connection.credentials.token, `${base(connection)}/trade`, {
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
    const position = await call<{ openPrice: number; volume: number }>(
      connection.fetch, connection.credentials.token, `${base(connection)}/positions/${encodeURIComponent(positionId)}`,
    );
    return { orderId: result.orderId ?? positionId, positionId, fillPrice: position.openPrice, filledUnits: position.volume * spec.contractSize };
  },

  async closePosition(connection, positionId) {
    const result = await call<TradeResult>(connection.fetch, connection.credentials.token, `${base(connection)}/trade`, {
      method: "POST",
      body: { actionType: "POSITION_CLOSE_ID", positionId },
    });
    checkTrade(result);
    return { closePrice: null };
  },

  async listOpenPositions(connection) {
    const positions = await call<Array<{ id: string; symbol: string; type: string; volume: number; openPrice: number; stopLoss?: number; takeProfit?: number; profit?: number }>>(
      connection.fetch, connection.credentials.token, `${base(connection)}/positions`,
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
      connection.fetch, connection.credentials.token, `${base(connection)}/history-deals/position/${encodeURIComponent(positionId)}`,
    );
    const exit = deals.filter((deal) => deal.entryType === "DEAL_ENTRY_OUT" || deal.entryType === "DEAL_ENTRY_OUT_BY").at(-1);
    if (!exit) return null;
    const realized = deals.reduce((sum, deal) => sum + (deal.profit ?? 0) + (deal.swap ?? 0) + (deal.commission ?? 0), 0);
    return { closePrice: exit.price ?? null, realizedPnl: realized, closedAt: exit.time ?? null };
  },
};
