// cTrader Open API (Spotware), used by IC Markets, Pepperstone, FxPro and
// other cTrader brokers. Users authorise the CorraTrade app with OAuth (see
// ctrader-oauth.ts); each call opens a short WebSocket session speaking the
// Open API's JSON protocol, authenticates the app and the account, does its
// work and closes. https://help.ctrader.com/open-api/
//
// Environment: CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET (from the Spotware app).
// Prices travel as integers scaled by 100,000; volumes in hundredths of a unit.

import { brokerSymbolRank, type Instrument } from "@trademind/shared/instruments/registry";
import { BrokerError, roundDownToStep, type BrokerAdapter, type Connection, type Environment, type SymbolCandidate } from "./types";

const HOSTS: Record<Environment, string> = { practice: "wss://demo.ctraderapi.com:5036", live: "wss://live.ctraderapi.com:5036" };
const PRICE_SCALE = 100_000;

// ProtoOAPayloadType values used here.
const T = {
  APPLICATION_AUTH_REQ: 2100, APPLICATION_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102, ACCOUNT_AUTH_RES: 2103,
  NEW_ORDER_REQ: 2106,
  CLOSE_POSITION_REQ: 2111,
  ASSET_LIST_REQ: 2112, ASSET_LIST_RES: 2113,
  SYMBOLS_LIST_REQ: 2114, SYMBOLS_LIST_RES: 2115,
  SYMBOL_BY_ID_REQ: 2116, SYMBOL_BY_ID_RES: 2117,
  TRADER_REQ: 2121, TRADER_RES: 2122,
  RECONCILE_REQ: 2124, RECONCILE_RES: 2125,
  EXECUTION_EVENT: 2126,
  SUBSCRIBE_SPOTS_REQ: 2127, SUBSCRIBE_SPOTS_RES: 2128,
  SPOT_EVENT: 2131,
  ORDER_ERROR_EVENT: 2132,
  DEAL_LIST_REQ: 2133, DEAL_LIST_RES: 2134,
  ERROR_RES: 2142,
  ACCOUNTS_BY_TOKEN_REQ: 2149, ACCOUNTS_BY_TOKEN_RES: 2150,
} as const;

const EXECUTION = { ORDER_FILLED: 3, ORDER_REJECTED: 7, ORDER_PARTIAL_FILL: 11 } as const;

type Message = { clientMsgId?: string; payloadType: number; payload: Record<string, unknown> };

/**
 * The Open API app a connection signs in through. A trader who registered their
 * own app at openapi.ctrader.com brings its id and secret with their tokens;
 * otherwise the platform's app (CTRADER_CLIENT_ID / CTRADER_CLIENT_SECRET,
 * used by the "Continue to cTrader" sign-in) is used.
 */
export function appCredentials(credentials: Record<string, string> = {}) {
  if (credentials.clientId && credentials.clientSecret) {
    return { clientId: credentials.clientId, clientSecret: credentials.clientSecret };
  }
  const clientId = process.env.CTRADER_CLIENT_ID;
  const clientSecret = process.env.CTRADER_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new BrokerError("auth", "Enter the Client ID and Client Secret of your cTrader Open API app.");
  }
  return { clientId, clientSecret };
}

/** cTrader's token endpoint; refresh tokens are swapped for a new pair. */
const TOKEN_URL = "https://openapi.ctrader.com/apps/token";

/**
 * Swaps a refresh token for a new access token (cTrader access tokens last
 * about a month). Returns the updated credentials; the caller stores them.
 */
export async function refreshAccessToken(credentials: Record<string, string>, fetchImpl: typeof fetch = fetch) {
  if (!credentials.refreshToken) throw new BrokerError("auth", "The cTrader access token has expired. Reconnect the account.");
  const { clientId, clientSecret } = appCredentials(credentials);
  const params = new URLSearchParams({ grant_type: "refresh_token", refresh_token: credentials.refreshToken, client_id: clientId, client_secret: clientSecret });
  let response: Response;
  try {
    response = await fetchImpl(`${TOKEN_URL}?${params.toString()}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new BrokerError("unavailable", "cTrader could not be reached to renew the access token.", true);
  }
  const body = (await response.json().catch(() => ({}))) as { accessToken?: string; access_token?: string; refreshToken?: string; refresh_token?: string; errorCode?: string };
  const accessToken = body.accessToken ?? body.access_token;
  if (!response.ok || !accessToken) {
    throw new BrokerError("auth", `cTrader did not renew the access token${body.errorCode ? ` (${body.errorCode})` : ""}. Reconnect the account.`);
  }
  // cTrader may or may not rotate the refresh token; keep the old one if not.
  return { ...credentials, accessToken, refreshToken: body.refreshToken ?? body.refresh_token ?? credentials.refreshToken };
}

/** A short cTrader session: open, authenticate the app, run `work`, close. */
async function withSession<T>(environment: Environment, credentials: Record<string, string>, work: (send: (type: number, payload: Record<string, unknown>, until?: (message: Message) => boolean) => Promise<Message>) => Promise<T>): Promise<T> {
  const { clientId, clientSecret } = appCredentials(credentials);
  const socket = new WebSocket(HOSTS[environment]);
  const waiting = new Map<string, { resolve: (message: Message) => void; reject: (error: Error) => void; until?: (message: Message) => boolean }>();
  let counter = 0;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new BrokerError("unavailable", "cTrader did not answer.", true)), 15_000);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(new BrokerError("unavailable", "cTrader could not be reached.", true)); }, { once: true });
  });

  socket.addEventListener("message", (event) => {
    let message: Message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    // Events (spots, executions) carry no clientMsgId; hand them to whoever waits for them.
    for (const [id, pending] of waiting) {
      const isReply = message.clientMsgId === id;
      // An order error event may arrive without the request's id; whoever waits for an execution gets it.
      const isAwaitedEvent = !message.clientMsgId && Boolean(pending.until) && (message.payloadType === T.ORDER_ERROR_EVENT || pending.until!(message));
      if (!isReply && !isAwaitedEvent) continue;
      if (message.payloadType === T.ERROR_RES || message.payloadType === T.ORDER_ERROR_EVENT) {
        waiting.delete(id);
        const code = String(message.payload.errorCode ?? "");
        const known = code === "CH_ACCESS_TOKEN_INVALID" || code === "OA_AUTH_TOKEN_EXPIRED" ? "auth" : code === "NOT_ENOUGH_MONEY" ? "insufficient_margin" : code === "MARKET_CLOSED" ? "market_closed" : code.includes("STOP") ? "invalid_stops" : "rejected";
        pending.reject(new BrokerError(known, `cTrader: ${message.payload.description ?? code}`));
      } else if (!pending.until || pending.until(message)) {
        waiting.delete(id);
        pending.resolve(message);
      }
    }
  });

  const send = (type: number, payload: Record<string, unknown>, until?: (message: Message) => boolean) =>
    new Promise<Message>((resolve, reject) => {
      const clientMsgId = `c${(counter += 1)}`;
      const timer = setTimeout(() => {
        waiting.delete(clientMsgId);
        reject(new BrokerError("unavailable", "cTrader timed out.", true));
      }, 15_000);
      waiting.set(clientMsgId, {
        resolve: (message) => { clearTimeout(timer); resolve(message); },
        reject: (error) => { clearTimeout(timer); reject(error); },
        until,
      });
      socket.send(JSON.stringify({ clientMsgId, payloadType: type, payload }));
    });

  try {
    await send(T.APPLICATION_AUTH_REQ, { clientId, clientSecret });
    return await work(send);
  } finally {
    socket.close();
  }
}

const accountNumber = (connection: Connection) => Number(connection.accountId);

type Send = Parameters<Parameters<typeof withSession>[2]>[0];

/**
 * Runs `work` with the trading account signed in. If cTrader rejects the
 * access token and a refresh token is stored, the token is renewed once, the
 * new pair is saved through `connection.onCredentialsChanged`, and the sign-in
 * is retried in the same session.
 */
async function authorised<T>(connection: Connection, work: (send: Send) => Promise<T>) {
  return withSession(connection.environment, connection.credentials, async (send) => {
    const signIn = () => send(T.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: accountNumber(connection), accessToken: connection.credentials.accessToken });
    try {
      await signIn();
    } catch (error) {
      if (!(error instanceof BrokerError && error.code === "auth" && connection.credentials.refreshToken)) throw error;
      const renewed = await refreshAccessToken(connection.credentials, connection.fetch);
      connection.credentials = renewed;
      await connection.onCredentialsChanged?.(renewed);
      await signIn();
    }
    return work(send);
  });
}

type SymbolDetail = { symbolId: number; digits: number; lotSize: number; minVolume: number; stepVolume: number; maxVolume?: number };

async function symbolDetail(send: Send, connection: Connection, symbolId: number) {
  const reply = await send(T.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: accountNumber(connection), symbolId: [symbolId] });
  const detail = (reply.payload.symbol as SymbolDetail[] | undefined)?.[0];
  if (!detail) throw new BrokerError("symbol_not_found", `cTrader has no details for symbol ${symbolId}.`);
  return detail;
}

/** For each market, the ids of the account's symbols that could be it, best first (own name before aliases). */
async function ctraderCandidates(connection: Connection, instruments: Instrument[]) {
  return authorised(connection, async (send) => {
    const reply = await send(T.SYMBOLS_LIST_REQ, { ctidTraderAccountId: accountNumber(connection) });
    const symbols = ((reply.payload.symbol as Array<{ symbolId: number; symbolName: string; enabled?: boolean }> | undefined) ?? []).filter((symbol) => symbol.enabled !== false);
    const result: Record<string, SymbolCandidate[]> = {};
    for (const instrument of instruments) {
      const ranked = symbols
        .map((symbol) => ({ id: String(symbol.symbolId), name: symbol.symbolName, rank: brokerSymbolRank(instrument, symbol.symbolName) }))
        .filter((item): item is { id: string; name: string; rank: number } => item.rank !== null)
        .sort((a, b) => a.rank - b.rank || a.name.length - b.name.length)
        .map((item) => ({ symbol: item.id, rank: item.rank }));
      if (ranked.length > 0) result[instrument.symbol] = ranked.slice(0, 5);
    }
    return result;
  });
}

export const ctrader: BrokerAdapter = {
  id: "ctrader",
  name: "cTrader",
  description: "cTrader brokers such as IC Markets, Pepperstone and FxPro. Connect with your own free cTrader Open API app.",
  environments: ["practice", "live"],
  // The trader's own Open API app and its tokens. When the platform has its
  // own app configured, the "Continue to cTrader" sign-in fills these in
  // instead (only the tokens; the platform app is then used).
  credentialFields: [
    {
      name: "clientId",
      label: "Client ID",
      secret: false,
      help: "openapi.ctrader.com → sign in with your cTrader ID → Applications → add an application. Once it is active, its Credentials show the Client ID.",
    },
    { name: "clientSecret", label: "Client secret", secret: true, help: "Shown next to the Client ID under your application's Credentials." },
    {
      name: "accessToken",
      label: "Access token",
      secret: true,
      help: "From your application's token page (Playground) on openapi.ctrader.com, with the trading scope. Choose the accounts CorraTrade may trade there.",
    },
    {
      name: "refreshToken",
      label: "Refresh token",
      secret: true,
      optional: true,
      help: "Issued with the access token. With it, CorraTrade renews the access token itself when it expires (about monthly); without it you reconnect then.",
    },
  ],

  async listAccounts(credentials, environment) {
    return withSession(environment, credentials, async (send) => {
      const reply = await send(T.ACCOUNTS_BY_TOKEN_REQ, { accessToken: credentials.accessToken });
      const accounts = (reply.payload.ctidTraderAccount as Array<{ ctidTraderAccountId: number; isLive: boolean; traderLogin?: number }> | undefined) ?? [];
      const matching = accounts.filter((account) => account.isLive === (environment === "live"));
      const result = [];
      for (const account of matching) {
        const connection = { environment, accountId: String(account.ctidTraderAccountId), credentials, fetch };
        await send(T.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: account.ctidTraderAccountId, accessToken: credentials.accessToken });
        const snapshot = await traderSnapshot(send, connection);
        result.push({ id: String(account.ctidTraderAccountId), label: `cTrader ${account.traderLogin ?? account.ctidTraderAccountId}`, currency: snapshot.currency, balance: snapshot.balance });
      }
      return result;
    });
  },

  account: (connection) => authorised(connection, (send) => traderSnapshot(send, connection)),

  async resolveSymbol(connection, instrument) {
    // Stored as the numeric id, which every trading call needs.
    return (await ctraderCandidates(connection, [instrument]))[instrument.symbol]?.[0]?.symbol ?? null;
  },

  async resolveSymbols(connection, instruments) {
    const ranked = await ctraderCandidates(connection, instruments);
    return Object.fromEntries(Object.entries(ranked).map(([market, list]) => [market, list[0].symbol]));
  },

  symbolCandidates: (connection, instruments) => ctraderCandidates(connection, instruments),

  async quote(connection, brokerSymbol) {
    return authorised(connection, async (send) => {
      const symbolId = Number(brokerSymbol);
      const spot = send(
        T.SUBSCRIBE_SPOTS_REQ,
        { ctidTraderAccountId: accountNumber(connection), symbolId: [symbolId] },
        (message) => message.payloadType === T.SPOT_EVENT && message.payload.symbolId === symbolId && message.payload.bid !== undefined && message.payload.ask !== undefined,
      );
      const event = await spot;
      return { bid: Number(event.payload.bid) / PRICE_SCALE, ask: Number(event.payload.ask) / PRICE_SCALE, time: new Date().toISOString() };
    });
  },

  async placeMarketOrder(connection, order) {
    return authorised(connection, async (send) => {
      const symbolId = Number(order.brokerSymbol);
      const detail = await symbolDetail(send, connection, symbolId);
      // Volumes are in hundredths of a unit.
      const volume = Math.min(roundDownToStep(order.units * 100, detail.stepVolume), detail.maxVolume ?? Number.POSITIVE_INFINITY);
      if (!(volume >= detail.minVolume)) throw new BrokerError("invalid_size", `The position is below cTrader's minimum of ${detail.minVolume / 100} units.`);
      // Market orders take stops relative to the fill, in 1/100,000 of the price,
      // so the distance is measured from the current executable price.
      const quoted = await send(
        T.SUBSCRIBE_SPOTS_REQ,
        { ctidTraderAccountId: accountNumber(connection), symbolId: [symbolId] },
        (message) => message.payloadType === T.SPOT_EVENT && message.payload.symbolId === symbolId && message.payload.ask !== undefined && message.payload.bid !== undefined,
      );
      const entry = Number(order.direction === "BUY" ? quoted.payload.ask : quoted.payload.bid) / PRICE_SCALE;
      // cTrader only accepts distances at the symbol's precision: a multiple of
      // 10^(5 - digits) (1 for 5-digit FX, 100 for 3-digit JPY pairs, 1000 for 2-digit gold).
      const tick = 10 ** Math.max(0, 5 - (Number.isInteger(detail.digits) ? detail.digits : 5));
      const relative = (distance: number) => Math.max(tick, Math.round((distance * PRICE_SCALE) / tick) * tick);
      const relativeStopLoss = relative(Math.abs(entry - order.stopLoss));
      const relativeTakeProfit = order.takeProfit === null ? undefined : relative(Math.abs(order.takeProfit - entry));
      const filled = await send(
        T.NEW_ORDER_REQ,
        {
          ctidTraderAccountId: accountNumber(connection),
          symbolId,
          orderType: 1, // MARKET
          tradeSide: order.direction === "BUY" ? 1 : 2,
          volume,
          relativeStopLoss,
          ...(relativeTakeProfit !== undefined ? { relativeTakeProfit } : {}),
          label: "corratrade",
          clientOrderId: order.clientOrderId.slice(0, 50),
        },
        (message) =>
          message.payloadType === T.EXECUTION_EVENT &&
          [EXECUTION.ORDER_FILLED, EXECUTION.ORDER_REJECTED].includes(Number(message.payload.executionType) as 3 | 7),
      );
      if (Number(filled.payload.executionType) === EXECUTION.ORDER_REJECTED) {
        const reason = String(filled.payload.errorCode ?? "");
        throw new BrokerError(reason === "NOT_ENOUGH_MONEY" ? "insufficient_margin" : "rejected", `cTrader rejected the order${reason ? `: ${reason}` : "."}`);
      }
      const position = filled.payload.position as { positionId: number; price: number; tradeData: { volume: number } } | undefined;
      const deal = filled.payload.deal as { orderId?: number; executionPrice?: number } | undefined;
      if (!position) throw new BrokerError("rejected", "cTrader filled the order without a position.");
      return {
        orderId: String(deal?.orderId ?? position.positionId),
        positionId: String(position.positionId),
        fillPrice: Number(deal?.executionPrice ?? position.price),
        filledUnits: Number(position.tradeData.volume) / 100,
      };
    });
  },

  async closePosition(connection, positionId) {
    return authorised(connection, async (send) => {
      const reconcile = await send(T.RECONCILE_REQ, { ctidTraderAccountId: accountNumber(connection) });
      const position = (reconcile.payload.position as Array<{ positionId: number; tradeData: { volume: number } }> | undefined)?.find((item) => String(item.positionId) === positionId);
      if (!position) return { closePrice: null };
      const event = await send(
        T.CLOSE_POSITION_REQ,
        { ctidTraderAccountId: accountNumber(connection), positionId: Number(positionId), volume: position.tradeData.volume },
        (message) => message.payloadType === T.EXECUTION_EVENT && Number(message.payload.executionType) === EXECUTION.ORDER_FILLED,
      );
      const deal = event.payload.deal as { executionPrice?: number } | undefined;
      return { closePrice: deal?.executionPrice ?? null };
    });
  },

  async listOpenPositions(connection) {
    return authorised(connection, async (send) => {
      const reconcile = await send(T.RECONCILE_REQ, { ctidTraderAccountId: accountNumber(connection) });
      const positions = (reconcile.payload.position as Array<{ positionId: number; price: number; stopLoss?: number; takeProfit?: number; tradeData: { symbolId: number; volume: number; tradeSide: number } }> | undefined) ?? [];
      return positions.map((position) => ({
        positionId: String(position.positionId),
        brokerSymbol: String(position.tradeData.symbolId),
        direction: position.tradeData.tradeSide === 1 ? ("BUY" as const) : ("SELL" as const),
        units: position.tradeData.volume / 100,
        entryPrice: position.price,
        stopLoss: position.stopLoss ?? null,
        takeProfit: position.takeProfit ?? null,
        unrealizedPnl: null,
      }));
    });
  },

  async closedPosition(connection, positionId) {
    return authorised(connection, async (send) => {
      const now = Date.now();
      const reply = await send(T.DEAL_LIST_REQ, { ctidTraderAccountId: accountNumber(connection), fromTimestamp: now - 30 * 86_400_000, toTimestamp: now });
      const deals = (reply.payload.deal as Array<{ positionId: number; executionPrice?: number; executionTimestamp?: number; closePositionDetail?: { grossProfit?: number; swap?: number; commission?: number; moneyDigits?: number } }> | undefined) ?? [];
      const exit = deals.filter((deal) => String(deal.positionId) === positionId && deal.closePositionDetail).at(-1);
      if (!exit) return null;
      const detail = exit.closePositionDetail!;
      const scale = 10 ** (detail.moneyDigits ?? 2);
      return {
        closePrice: exit.executionPrice ?? null,
        realizedPnl: ((detail.grossProfit ?? 0) + (detail.swap ?? 0) + (detail.commission ?? 0)) / scale,
        closedAt: exit.executionTimestamp ? new Date(exit.executionTimestamp).toISOString() : null,
      };
    });
  },
};

async function traderSnapshot(send: Send, connection: Pick<Connection, "accountId">) {
  const ctidTraderAccountId = Number(connection.accountId);
  const trader = await send(T.TRADER_REQ, { ctidTraderAccountId });
  const info = trader.payload.trader as { balance: number; moneyDigits?: number; depositAssetId: number };
  const assets = await send(T.ASSET_LIST_REQ, { ctidTraderAccountId });
  const currency = (assets.payload.asset as Array<{ assetId: number; name: string }> | undefined)?.find((asset) => asset.assetId === info.depositAssetId)?.name ?? "USD";
  const balance = info.balance / 10 ** (info.moneyDigits ?? 2);
  return { balance, equity: balance, currency, marginAvailable: null };
}
