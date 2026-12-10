// OANDA v20 REST. The reference adapter: token authentication, practice and
// live hosts, market orders with stop loss and take profit attached on fill.
// https://developer.oanda.com/rest-live-v20/introduction/

import { BrokerError, httpError, roundDownToStep, type BrokerAdapter, type Connection, type Environment } from "./types";

const HOSTS: Record<Environment, string> = {
  practice: "https://api-fxpractice.oanda.com",
  live: "https://api-fxtrade.oanda.com",
};

type InstrumentSpec = { name: string; displayPrecision: number; tradeUnitsPrecision: number; minimumTradeSize: string };

async function call<T>(
  fetchImpl: typeof fetch,
  environment: Environment,
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(`${HOSTS[environment]}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "accept-datetime-format": "RFC3339",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BrokerError("unavailable", "OANDA could not be reached.", true);
  }
  const body = (await response.json().catch(() => ({}))) as T & { errorMessage?: string };
  if (!response.ok) throw httpError("OANDA", response.status, body.errorMessage ?? "", [token]);
  return body;
}

const token = (connection: Connection) => connection.credentials.token;
const accountPath = (connection: Connection) => `/v3/accounts/${encodeURIComponent(connection.accountId)}`;

async function instrumentSpec(connection: Connection, brokerSymbol: string): Promise<InstrumentSpec | null> {
  const body = await call<{ instruments?: InstrumentSpec[] }>(
    connection.fetch,
    connection.environment,
    token(connection),
    `${accountPath(connection)}/instruments?instruments=${encodeURIComponent(brokerSymbol)}`,
  );
  return body.instruments?.[0] ?? null;
}

const REJECTIONS: Record<string, { code: BrokerError["code"]; text: string }> = {
  INSUFFICIENT_MARGIN: { code: "insufficient_margin", text: "There is not enough margin in the account." },
  MARKET_HALTED: { code: "market_closed", text: "The market is closed." },
  STOP_LOSS_ON_FILL_LOSS: { code: "invalid_stops", text: "The stop is on the wrong side of the price." },
  TAKE_PROFIT_ON_FILL_LOSS: { code: "invalid_stops", text: "The target is on the wrong side of the price." },
  UNITS_MINIMUM_NOT_MET: { code: "invalid_size", text: "The size is below OANDA's minimum." },
};

export const oanda: BrokerAdapter = {
  id: "oanda",
  name: "OANDA",
  description: "Forex and CFDs with a free practice account. Connect with a personal access token.",
  environments: ["practice", "live"],
  credentialFields: [
    {
      name: "token",
      label: "Personal access token",
      secret: true,
      help: "In OANDA's portal: My Account → Manage API Access → Generate. Practice and live accounts have separate tokens.",
    },
  ],

  async listAccounts(credentials, environment, fetchImpl) {
    const list = await call<{ accounts: Array<{ id: string }> }>(fetchImpl, environment, credentials.token, "/v3/accounts");
    return Promise.all(
      list.accounts.map(async ({ id }) => {
        const summary = await call<{ account: { id: string; alias?: string; currency: string; balance: string } }>(
          fetchImpl, environment, credentials.token, `/v3/accounts/${encodeURIComponent(id)}/summary`,
        );
        return { id, label: summary.account.alias || id, currency: summary.account.currency, balance: Number(summary.account.balance) };
      }),
    );
  },

  async account(connection) {
    const body = await call<{ account: { balance: string; NAV: string; currency: string; marginAvailable: string } }>(
      connection.fetch, connection.environment, token(connection), `${accountPath(connection)}/summary`,
    );
    return {
      balance: Number(body.account.balance),
      equity: Number(body.account.NAV),
      currency: body.account.currency,
      marginAvailable: Number(body.account.marginAvailable),
    };
  },

  async resolveSymbol(connection, instrument) {
    const name = instrument.brokerSymbols.oanda;
    if (!name) return null;
    return (await instrumentSpec(connection, name)) ? name : null;
  },

  async quote(connection, brokerSymbol) {
    const body = await call<{ prices: Array<{ bids: Array<{ price: string }>; asks: Array<{ price: string }>; time: string; tradeable?: boolean }> }>(
      connection.fetch, connection.environment, token(connection), `${accountPath(connection)}/pricing?instruments=${encodeURIComponent(brokerSymbol)}`,
    );
    const price = body.prices?.[0];
    const bid = Number(price?.bids?.[0]?.price);
    const ask = Number(price?.asks?.[0]?.price);
    if (!(bid > 0) || !(ask >= bid)) throw new BrokerError("unavailable", `OANDA returned no usable price for ${brokerSymbol}.`, true);
    if (price.tradeable === false) throw new BrokerError("market_closed", `${brokerSymbol} is not tradeable right now.`);
    return { bid, ask, time: price.time };
  },

  async placeMarketOrder(connection, order) {
    const spec = await instrumentSpec(connection, order.brokerSymbol);
    if (!spec) throw new BrokerError("symbol_not_found", `${order.brokerSymbol} is not available on this account.`);
    const units = roundDownToStep(order.units, 10 ** -spec.tradeUnitsPrecision);
    if (!(units >= Number(spec.minimumTradeSize))) {
      throw new BrokerError("invalid_size", `The position (${units} units) is below OANDA's minimum of ${spec.minimumTradeSize}.`);
    }
    const price = (value: number) => value.toFixed(spec.displayPrecision);
    const signed = order.direction === "BUY" ? units : -units;
    const body = await call<{
      orderFillTransaction?: { id: string; price: string; units: string; tradeOpened?: { tradeID: string; units: string; price: string } };
      orderCancelTransaction?: { reason: string };
    }>(connection.fetch, connection.environment, token(connection), `${accountPath(connection)}/orders`, {
      method: "POST",
      body: {
        order: {
          type: "MARKET",
          instrument: order.brokerSymbol,
          units: String(signed),
          timeInForce: "FOK",
          // OPEN_ONLY: on accounts without hedging, DEFAULT would let an opposite
          // order close or shrink an open trade (the strategy's or the trader's own)
          // instead of opening one. OPEN_ONLY makes OANDA cancel such an order.
          positionFill: "OPEN_ONLY",
          stopLossOnFill: { price: price(order.stopLoss), timeInForce: "GTC" },
          ...(order.takeProfit !== null ? { takeProfitOnFill: { price: price(order.takeProfit), timeInForce: "GTC" } } : {}),
          clientExtensions: { id: order.clientOrderId.slice(0, 64), tag: "corratrade" },
        },
      },
    });
    if (body.orderCancelTransaction) {
      const reason = body.orderCancelTransaction.reason;
      const known = REJECTIONS[reason];
      throw new BrokerError(known?.code ?? "rejected", known ? `${known.text} (${reason})` : `OANDA cancelled the order: ${reason}.`);
    }
    const fill = body.orderFillTransaction;
    if (!fill?.tradeOpened) throw new BrokerError("rejected", "OANDA accepted the order but opened no trade.");
    return {
      orderId: fill.id,
      positionId: fill.tradeOpened.tradeID,
      fillPrice: Number(fill.tradeOpened.price ?? fill.price),
      filledUnits: Math.abs(Number(fill.tradeOpened.units)),
    };
  },

  async closePosition(connection, positionId) {
    const body = await call<{ orderFillTransaction?: { price: string } }>(
      connection.fetch, connection.environment, token(connection),
      `${accountPath(connection)}/trades/${encodeURIComponent(positionId)}/close`,
      { method: "PUT", body: { units: "ALL" } },
    );
    return { closePrice: body.orderFillTransaction ? Number(body.orderFillTransaction.price) : null };
  },

  async listOpenPositions(connection) {
    const body = await call<{
      trades: Array<{ id: string; instrument: string; currentUnits: string; price: string; unrealizedPL: string; stopLossOrder?: { price: string }; takeProfitOrder?: { price: string } }>;
    }>(connection.fetch, connection.environment, token(connection), `${accountPath(connection)}/openTrades`);
    return body.trades.map((trade) => ({
      positionId: trade.id,
      brokerSymbol: trade.instrument,
      direction: Number(trade.currentUnits) >= 0 ? ("BUY" as const) : ("SELL" as const),
      units: Math.abs(Number(trade.currentUnits)),
      entryPrice: Number(trade.price),
      stopLoss: trade.stopLossOrder ? Number(trade.stopLossOrder.price) : null,
      takeProfit: trade.takeProfitOrder ? Number(trade.takeProfitOrder.price) : null,
      unrealizedPnl: Number(trade.unrealizedPL),
    }));
  },

  async closedPosition(connection, positionId) {
    const body = await call<{ trade: { state: string; averageClosePrice?: string; realizedPL?: string; closeTime?: string } }>(
      connection.fetch, connection.environment, token(connection), `${accountPath(connection)}/trades/${encodeURIComponent(positionId)}`,
    );
    if (body.trade.state !== "CLOSED") return null;
    return {
      closePrice: body.trade.averageClosePrice ? Number(body.trade.averageClosePrice) : null,
      realizedPnl: body.trade.realizedPL ? Number(body.trade.realizedPL) : null,
      closedAt: body.trade.closeTime ?? null,
    };
  },
};
