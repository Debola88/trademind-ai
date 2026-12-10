// Capital.com REST API (demo and live). API key plus the API key's own
// password, a session per run, deals confirmed by reference.
// https://open-api.capital.com/

import { BrokerError, roundDownToStep, roundPrice, type BrokerAdapter, type Connection } from "./types";
import { confirmDeal, connectionSession, openSession, searchEpic, sessionCall, type SessionConfig } from "./dealing-session";

const config: SessionConfig = {
  broker: "capital",
  name: "Capital.com",
  host: (environment) => (environment === "live" ? "https://api-capital.backend-capital.com" : "https://demo-api-capital.backend-capital.com"),
  apiKeyHeader: "X-CAP-API-KEY",
  login: (credentials) => ({ identifier: credentials.identifier, password: credentials.password, encryptedPassword: false }),
  sessionPath: "/api/v1/session",
};

type MarketDetails = {
  instrument: { epic: string; lotSize?: number; currency?: string };
  dealingRules?: { minDealSize?: { value: number }; minSizeIncrement?: { value: number } };
  snapshot: { bid: number; offer: number; marketStatus: string; updateTime?: string; decimalPlacesFactor?: number };
};

async function details(connection: Connection, epic: string) {
  const session = await connectionSession(config, connection);
  return sessionCall<MarketDetails>(config, session, connection.fetch, `/api/v1/markets/${encodeURIComponent(epic)}`);
}

export const capital: BrokerAdapter = {
  id: "capital",
  name: "Capital.com",
  description: "CFDs on forex, indices, commodities, shares and crypto. Create an API key in Settings → API integrations.",
  environments: ["practice", "live"],
  credentialFields: [
    { name: "apiKey", label: "API key", secret: true, help: "Capital.com web platform → Settings → API integrations → Generate new key." },
    { name: "identifier", label: "Login email", secret: false, help: "The email you sign in to Capital.com with." },
    { name: "password", label: "API key password", secret: true, help: "The custom password you set when generating the key (not your login password)." },
  ],

  async listAccounts(credentials, environment, fetchImpl) {
    const session = await openSession(config, credentials, environment, fetchImpl);
    const body = await sessionCall<{ accounts: Array<{ accountId: string; accountName: string; currency: string; balance: { balance: number } }> }>(
      config, session, fetchImpl, "/api/v1/accounts",
    );
    return body.accounts.map((account) => ({ id: account.accountId, label: account.accountName, currency: account.currency, balance: account.balance.balance }));
  },

  async account(connection) {
    const session = await connectionSession(config, connection);
    const body = await sessionCall<{ accounts: Array<{ accountId: string; currency: string; balance: { balance: number; available: number; profitLoss: number } }> }>(
      config, session, connection.fetch, "/api/v1/accounts",
    );
    const account = body.accounts.find((item) => item.accountId === connection.accountId);
    if (!account) throw new BrokerError("auth", "This Capital.com account is no longer available to the API key.");
    return { balance: account.balance.balance, equity: account.balance.balance + account.balance.profitLoss, currency: account.currency, marginAvailable: account.balance.available };
  },

  async resolveSymbol(connection, instrument) {
    const session = await connectionSession(config, connection);
    return searchEpic(config, session, connection.fetch, instrument, { path: "/api/v1/markets" });
  },

  async quote(connection, epic) {
    const { snapshot } = await details(connection, epic);
    if (snapshot.marketStatus !== "TRADEABLE") throw new BrokerError("market_closed", `${epic} is not tradeable right now.`);
    return { bid: snapshot.bid, ask: snapshot.offer, time: snapshot.updateTime ?? new Date().toISOString() };
  },

  async placeMarketOrder(connection, order) {
    const market = await details(connection, order.brokerSymbol);
    // Capital.com sizes deals in instrument lots; lotSize is units per lot.
    const lotSize = market.instrument.lotSize && market.instrument.lotSize > 0 ? market.instrument.lotSize : 1;
    const step = market.dealingRules?.minSizeIncrement?.value ?? 0.01;
    const size = roundDownToStep(order.units / lotSize, step);
    const minimum = market.dealingRules?.minDealSize?.value ?? step;
    if (!(size >= minimum)) throw new BrokerError("invalid_size", `The position is below Capital.com's minimum deal size of ${minimum}.`);
    const session = await connectionSession(config, connection);
    // Levels at the market's quoted precision (the broker rejects extra decimals).
    const decimals = market.snapshot.decimalPlacesFactor ?? order.instrument.priceDecimals;
    const placed = await sessionCall<{ dealReference: string }>(config, session, connection.fetch, "/api/v1/positions", {
      method: "POST",
      body: {
        epic: order.brokerSymbol,
        direction: order.direction,
        size,
        guaranteedStop: false,
        stopLevel: roundPrice(order.stopLoss, decimals),
        ...(order.takeProfit !== null ? { profitLevel: roundPrice(order.takeProfit, decimals) } : {}),
      },
    });
    const confirmation = await confirmDeal(config, session, connection.fetch, "/api/v1/confirms", placed.dealReference);
    const positionId = confirmation.affectedDeals?.[0]?.dealId ?? confirmation.dealId;
    if (!positionId) throw new BrokerError("rejected", "Capital.com confirmed the deal without a position id.");
    return {
      orderId: placed.dealReference,
      positionId,
      fillPrice: Number(confirmation.level),
      filledUnits: Number(confirmation.size ?? size) * lotSize,
    };
  },

  async closePosition(connection, positionId) {
    const session = await connectionSession(config, connection);
    const closed = await sessionCall<{ dealReference: string }>(config, session, connection.fetch, `/api/v1/positions/${encodeURIComponent(positionId)}`, { method: "DELETE" });
    const confirmation = await confirmDeal(config, session, connection.fetch, "/api/v1/confirms", closed.dealReference);
    return { closePrice: confirmation.level ?? null };
  },

  async listOpenPositions(connection) {
    const session = await connectionSession(config, connection);
    const body = await sessionCall<{
      positions: Array<{ position: { dealId: string; direction: "BUY" | "SELL"; size: number; level: number; stopLevel?: number; profitLevel?: number; upl?: number }; market: { epic: string } }>;
    }>(config, session, connection.fetch, "/api/v1/positions");
    return body.positions.map(({ position, market }) => ({
      positionId: position.dealId,
      brokerSymbol: market.epic,
      direction: position.direction,
      units: position.size,
      entryPrice: position.level,
      stopLoss: position.stopLevel ?? null,
      takeProfit: position.profitLevel ?? null,
      unrealizedPnl: position.upl ?? null,
    }));
  },

  // Capital.com does not expose a reliable per-position close record; the
  // trade history shows the result and the account balance reflects it.
  async closedPosition() {
    return { closePrice: null, realizedPnl: null, closedAt: null };
  },
};
