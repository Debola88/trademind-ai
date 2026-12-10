// IG REST trading API (demo and live CFD accounts). API key plus the IG
// username and password; deals confirmed by reference.
// https://labs.ig.com/rest-trading-api-reference

import { BrokerError, roundDownToStep, roundPrice, type BrokerAdapter, type Connection } from "./types";
import { confirmDeal, connectionSession, openSession, searchEpic, sessionCall, type SessionConfig } from "./dealing-session";

const config: SessionConfig = {
  broker: "ig",
  name: "IG",
  host: (environment) => (environment === "live" ? "https://api.ig.com/gateway/deal" : "https://demo-api.ig.com/gateway/deal"),
  apiKeyHeader: "X-IG-API-KEY",
  login: (credentials) => ({ identifier: credentials.username, password: credentials.password }),
  sessionPath: "/session",
  sessionVersion: "2",
};

type MarketDetails = {
  instrument: { epic: string; contractSize?: string; lotSize?: number; currencies?: Array<{ code: string; isDefault: boolean }> };
  dealingRules?: { minDealSize?: { value: number } };
  snapshot: { bid: number; offer: number; marketStatus: string; updateTime?: string; decimalPlacesFactor?: number };
};

async function details(connection: Connection, epic: string) {
  const session = await connectionSession(config, connection);
  return sessionCall<MarketDetails>(config, session, connection.fetch, `/markets/${encodeURIComponent(epic)}`, { version: "3" });
}

/** IG deals are in contracts; contractSize is units of the underlying per contract. */
function contractUnits(market: MarketDetails) {
  const size = Number(market.instrument.contractSize);
  return Number.isFinite(size) && size > 0 ? size : 1;
}

export const ig: BrokerAdapter = {
  id: "ig",
  name: "IG",
  description: "CFD accounts on forex, indices, commodities and shares. Spread-betting accounts are not supported.",
  environments: ["practice", "live"],
  credentialFields: [
    { name: "apiKey", label: "API key", secret: true, help: "IG web platform → My IG → Settings → API keys. Demo and live keys are separate." },
    { name: "username", label: "Username", secret: false, help: "Your IG username (not your email)." },
    { name: "password", label: "Password", secret: true, help: "Your IG password." },
  ],

  async listAccounts(credentials, environment, fetchImpl) {
    const session = await openSession(config, credentials, environment, fetchImpl);
    const body = await sessionCall<{ accounts: Array<{ accountId: string; accountName: string; accountType: string; currency: string; balance: { balance: number } }> }>(
      config, session, fetchImpl, "/accounts",
    );
    return body.accounts
      .filter((account) => account.accountType === "CFD")
      .map((account) => ({ id: account.accountId, label: account.accountName, currency: account.currency, balance: account.balance.balance }));
  },

  async account(connection) {
    const session = await connectionSession(config, connection);
    const body = await sessionCall<{ accounts: Array<{ accountId: string; currency: string; balance: { balance: number; available: number; profitLoss: number } }> }>(
      config, session, connection.fetch, "/accounts",
    );
    const account = body.accounts.find((item) => item.accountId === connection.accountId);
    if (!account) throw new BrokerError("auth", "This IG account is no longer available to these credentials.");
    return { balance: account.balance.balance, equity: account.balance.balance + account.balance.profitLoss, currency: account.currency, marginAvailable: account.balance.available };
  },

  async resolveSymbol(connection, instrument) {
    const session = await connectionSession(config, connection);
    // Rolling cash CFDs only ("-" expiry), not dated futures.
    return searchEpic(config, session, connection.fetch, instrument, { path: "/markets", accept: (market) => !market.expiry || market.expiry === "-" || market.expiry === "DFB" });
  },

  async quote(connection, epic) {
    const { snapshot } = await details(connection, epic);
    if (snapshot.marketStatus !== "TRADEABLE") throw new BrokerError("market_closed", `${epic} is not tradeable right now.`);
    // IG's updateTime is a bare clock time, so the quote is stamped on arrival.
    return { bid: snapshot.bid, ask: snapshot.offer, time: new Date().toISOString() };
  },

  async placeMarketOrder(connection, order) {
    const market = await details(connection, order.brokerSymbol);
    const perContract = contractUnits(market);
    const minimum = market.dealingRules?.minDealSize?.value ?? 0.5;
    const size = roundDownToStep(order.units / perContract, 0.01);
    if (!(size >= minimum)) throw new BrokerError("invalid_size", `The position is below IG's minimum of ${minimum} contracts.`);
    const currency = market.instrument.currencies?.find((item) => item.isDefault)?.code ?? market.instrument.currencies?.[0]?.code;
    const session = await connectionSession(config, connection);
    // Levels at the market's quoted precision (IG rejects extra decimals).
    const decimals = market.snapshot.decimalPlacesFactor ?? order.instrument.priceDecimals;
    const placed = await sessionCall<{ dealReference: string }>(config, session, connection.fetch, "/positions/otc", {
      method: "POST",
      version: "2",
      body: {
        epic: order.brokerSymbol,
        expiry: "-",
        direction: order.direction,
        size,
        orderType: "MARKET",
        currencyCode: currency,
        forceOpen: true,
        guaranteedStop: false,
        stopLevel: roundPrice(order.stopLoss, decimals),
        ...(order.takeProfit !== null ? { limitLevel: roundPrice(order.takeProfit, decimals) } : {}),
        dealReference: order.clientOrderId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 30),
      },
    });
    const confirmation = await confirmDeal(config, session, connection.fetch, "/confirms", placed.dealReference);
    if (!confirmation.dealId) throw new BrokerError("rejected", "IG confirmed the deal without a deal id.");
    return { orderId: placed.dealReference, positionId: confirmation.dealId, fillPrice: Number(confirmation.level), filledUnits: Number(confirmation.size ?? size) * perContract };
  },

  async closePosition(connection, positionId) {
    const session = await connectionSession(config, connection);
    const open = await sessionCall<{ position: { direction: "BUY" | "SELL"; size: number } }>(config, session, connection.fetch, `/positions/${encodeURIComponent(positionId)}`, { version: "2" });
    // IG closes with a POST carrying the _method: DELETE header.
    const closed = await sessionCall<{ dealReference: string }>(config, session, connection.fetch, "/positions/otc", {
      method: "POST",
      version: "1",
      headers: { _method: "DELETE" },
      body: { dealId: positionId, direction: open.position.direction === "BUY" ? "SELL" : "BUY", size: open.position.size, orderType: "MARKET" },
    });
    const confirmation = await confirmDeal(config, session, connection.fetch, "/confirms", closed.dealReference);
    return { closePrice: confirmation.level ?? null };
  },

  async listOpenPositions(connection) {
    const session = await connectionSession(config, connection);
    const body = await sessionCall<{
      positions: Array<{ position: { dealId: string; direction: "BUY" | "SELL"; size: number; level: number; stopLevel?: number; limitLevel?: number; contractSize?: number }; market: { epic: string } }>;
    }>(config, session, connection.fetch, "/positions", { version: "2" });
    return body.positions.map(({ position, market }) => ({
      positionId: position.dealId,
      brokerSymbol: market.epic,
      direction: position.direction,
      units: position.size * (position.contractSize ?? 1),
      entryPrice: position.level,
      stopLoss: position.stopLevel ?? null,
      takeProfit: position.limitLevel ?? null,
      unrealizedPnl: null,
    }));
  },

  async closedPosition() {
    return { closePrice: null, realizedPnl: null, closedAt: null };
  },
};
