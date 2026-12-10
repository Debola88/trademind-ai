// Shared plumbing for IG and Capital.com, whose APIs follow the same pattern:
// log in for a short-lived session (CST and X-SECURITY-TOKEN headers), place
// a deal, then confirm it by its deal reference.

import { matchBrokerSymbol, type BrokerId, type Instrument } from "@trademind/shared/instruments/registry";
import { BrokerError, httpError, type Connection } from "./types";

export type SessionConfig = {
  broker: BrokerId;
  name: string;
  host: (environment: Connection["environment"]) => string;
  apiKeyHeader: string;
  /** How the login body names the user field. */
  login: (credentials: Record<string, string>) => Record<string, unknown>;
  sessionPath: string;
  sessionVersion?: string;
};

export type Session = { host: string; headers: Record<string, string> };

// One session per connection within a single request or job run.
const sessions = new WeakMap<object, Promise<Session>>();

export async function openSession(config: SessionConfig, credentials: Record<string, string>, environment: Connection["environment"], fetchImpl: typeof fetch, accountId?: string): Promise<Session & { body: Record<string, unknown> }> {
  const host = config.host(environment);
  let response: Response;
  try {
    response = await fetchImpl(`${host}${config.sessionPath}`, {
      method: "POST",
      headers: {
        [config.apiKeyHeader]: credentials.apiKey,
        "content-type": "application/json",
        accept: "application/json",
        ...(config.sessionVersion ? { version: config.sessionVersion } : {}),
      },
      body: JSON.stringify(config.login(credentials)),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BrokerError("unavailable", `${config.name} could not be reached.`, true);
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw httpError(config.name, response.status, String(body.errorCode ?? ""), [credentials.apiKey, credentials.password]);
  }
  const cst = response.headers.get("cst");
  const security = response.headers.get("x-security-token");
  if (!cst || !security) throw new BrokerError("auth", `${config.name} did not return a session.`);
  const session = { host, headers: { [config.apiKeyHeader]: credentials.apiKey, CST: cst, "X-SECURITY-TOKEN": security }, body };
  const current = body.currentAccountId;
  if (accountId && current && current !== accountId) {
    await sessionCall(config, session, fetchImpl, config.sessionPath, { method: "PUT", body: { accountId }, version: "1" });
  }
  return session;
}

export function connectionSession(config: SessionConfig, connection: Connection) {
  if (!sessions.has(connection)) {
    sessions.set(connection, openSession(config, connection.credentials, connection.environment, connection.fetch, connection.accountId));
  }
  return sessions.get(connection)!;
}

export async function sessionCall<T>(
  config: SessionConfig,
  session: Session,
  fetchImpl: typeof fetch,
  path: string,
  init: { method?: string; body?: unknown; version?: string; headers?: Record<string, string> } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(`${session.host}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...session.headers,
        "content-type": "application/json",
        accept: "application/json",
        ...(init.version ? { version: init.version } : {}),
        ...(init.headers ?? {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BrokerError("unavailable", `${config.name} could not be reached.`, true);
  }
  const body = (await response.json().catch(() => ({}))) as T & { errorCode?: string };
  if (!response.ok) throw httpError(config.name, response.status, String(body.errorCode ?? ""), Object.values(session.headers));
  return body;
}

export type DealConfirmation = { dealStatus?: string; reason?: string; dealId?: string; level?: number; size?: number; affectedDeals?: Array<{ dealId: string; status?: string }> };

/** Pause between confirmation reads; injectable so tests do not wait. */
export const confirmTiming = { delayMs: 700, attempts: 4 };

/**
 * Reads a deal's outcome; a rejected deal becomes a BrokerError with the
 * broker's reason. The confirmation can lag the deal by a moment, and the deal
 * may already be live, so a "not found" is read again a few times before
 * giving up rather than reporting a trade that exists as failed.
 */
export async function confirmDeal(config: SessionConfig, session: Session, fetchImpl: typeof fetch, confirmsPath: string, dealReference: string, version?: string) {
  let confirmation: DealConfirmation | undefined;
  for (let attempt = 1; ; attempt += 1) {
    try {
      confirmation = await sessionCall<DealConfirmation>(config, session, fetchImpl, `${confirmsPath}/${encodeURIComponent(dealReference)}`, { version });
      break;
    } catch (error) {
      const notYet = error instanceof BrokerError && (/HTTP 404/.test(error.message) || error.retryable);
      if (!notYet || attempt >= confirmTiming.attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, confirmTiming.delayMs));
    }
  }
  if (confirmation.dealStatus !== "ACCEPTED") {
    const reason = confirmation.reason ?? "UNKNOWN";
    const code = /MARGIN|FUNDS/.test(reason) ? "insufficient_margin" : /CLOSED|OFFLINE/.test(reason) ? "market_closed" : /STOP|LIMIT/.test(reason) ? "invalid_stops" : /SIZE/.test(reason) ? "invalid_size" : "rejected";
    throw new BrokerError(code, `${config.name} rejected the deal: ${reason}.`);
  }
  return confirmation;
}

/** Searches the broker's markets for a registry instrument by its names and aliases. */
export async function searchEpic(
  config: SessionConfig,
  session: Session,
  fetchImpl: typeof fetch,
  instrument: Instrument,
  { path, accept }: { path: string; accept?: (market: { epic: string; instrumentName?: string; instrumentType?: string; expiry?: string }) => boolean },
) {
  const terms = [...new Set([instrument.aliases[0] ?? instrument.symbol, instrument.name, instrument.symbol.replace("/", "")])];
  for (const term of terms) {
    const body = await sessionCall<{ markets?: Array<{ epic: string; instrumentName?: string; instrumentType?: string; expiry?: string }> }>(
      config, session, fetchImpl, `${path}?searchTerm=${encodeURIComponent(term)}`,
    );
    for (const market of body.markets ?? []) {
      if (accept && !accept(market)) continue;
      const byEpic = matchBrokerSymbol(config.broker, market.epic);
      const byName = market.instrumentName ? matchBrokerSymbol(config.broker, market.instrumentName) : null;
      if (byEpic?.symbol === instrument.symbol || byName?.symbol === instrument.symbol) return market.epic;
    }
  }
  return null;
}
