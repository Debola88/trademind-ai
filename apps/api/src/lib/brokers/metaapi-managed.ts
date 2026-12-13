// MetaTrader by login: CorraTrade adds the trader's MT4/MT5 account to its own
// MetaApi account (METAAPI_TOKEN), so the trader only types their MT login,
// password and server. https://metaapi.cloud/docs/provisioning/
//
//   start ──201──▶ account id ──poll status──▶ deployed + connected ──finish──▶ broker connection
//     │ 202: MetaApi is detecting the broker's settings; the browser retries
//     │      with the same transaction id after Retry-After.
//     ▼ error (wrong password, unknown server …): recorded, the same details
//       are refused for a while (MetaApi may charge for each failed add).
//
// The password is sent to MetaApi once and never stored. Every account added
// is on the site owner's MetaApi bill, so each one is tracked in
// metaapi_managed_accounts and deleted at MetaApi when the trader disconnects
// it, abandons the connect form, or is deleted (cleanupManagedAccounts).

import { createHash, createHmac, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { keyringFromEnv } from "../crypto";
import { BrokerError, type Environment } from "./types";
import { PROVISIONING, call, clientHost, isCentCurrency, platformMetaApiToken } from "./metaapi";

type Db = Pick<PoolClient, "query">;

export type MtPlatform = "mt4" | "mt5";

/** Accounts one trader may have added at once (each costs the site owner). */
export const maxAccountsPerUser = () => Math.max(1, Number(process.env.METAAPI_MAX_ACCOUNTS_PER_USER) || 3);
/** Failed adds one trader may make in an hour. */
export const FAILURES_PER_HOUR = 5;
/** How long one "add account" request waits for MetaApi before the browser is told to ask again. */
const CREATE_WAIT_MS = 50_000;
/** An account added but never connected is removed after this long. */
export const ABANDONED_AFTER_MINUTES = 60;

export const managedAvailable = () => Boolean(platformMetaApiToken());

/**
 * A tag naming the database that added an account. Two sites (production and
 * a staging copy) may share one MetaApi token; each only ever removes the
 * untracked accounts it added itself, never the other's live ones.
 */
export function instanceTag(databaseUrl = process.env.DATABASE_URL ?? "") {
  let place = databaseUrl;
  try {
    const url = new URL(databaseUrl);
    place = `${url.hostname}:${url.port}${url.pathname}`;
  } catch {
    // Not a URL: hash it as it is.
  }
  return `db-${createHash("sha256").update(place).digest("hex").slice(0, 12)}`;
}

/** A problem the trader can act on, with a code the connect form can show. */
export class ManagedAccountError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400, readonly servers: string[] = []) {
    super(message);
    this.name = "ManagedAccountError";
  }
}

function requireToken() {
  const token = platformMetaApiToken();
  if (!token) throw new ManagedAccountError("unavailable", "Connecting with a MetaTrader login is switched off on this site right now.", 503);
  return token;
}

// ------------------------------------------------------------------ input

export type StartInput = {
  platform: string;
  server: string;
  login: string;
  password: string;
  environment: Environment;
  /** Repeats a request that MetaApi answered with 202. */
  transactionId?: string;
  /** The broker's company name, which helps MetaApi find the server. */
  brokerName?: string;
  /** Set by the server from the trader's plan, never from the request. Falls back to the site-wide default. */
  maxAccounts?: number;
};

function cleanInput(input: StartInput) {
  const platform = input.platform === "mt4" || input.platform === "mt5" ? input.platform : null;
  if (!platform) throw new ManagedAccountError("platform", "Choose MetaTrader 4 or MetaTrader 5.");
  const login = input.login.trim();
  if (!/^\d{3,20}$/.test(login)) throw new ManagedAccountError("login", "Enter the MT login number (digits only).");
  const server = input.server.trim();
  if (!server || server.length > 100) throw new ManagedAccountError("server", "Enter the server name exactly as your broker shows it, e.g. Exness-MT5Trial8.");
  if (!input.password || input.password.length > 100) throw new ManagedAccountError("password", "Enter the account's trading password.");
  const transactionId = input.transactionId && /^[a-f0-9]{32}$/.test(input.transactionId) ? input.transactionId : randomBytes(16).toString("hex");
  return { platform: platform as MtPlatform, login, server, password: input.password, transactionId };
}

/** HMAC of the details, keyed with the app's encryption key, so the password cannot be recovered from it. */
function attemptHash(platform: string, server: string, login: string, password: string) {
  const keyring = keyringFromEnv();
  const key = keyring.keys.get(keyring.currentId)!;
  return createHmac("sha256", key).update(`${platform}\n${server.toLowerCase()}\n${login}\n${password}`).digest("hex");
}

/**
 * SQL (for alias m) that is true while a broker connection still uses the
 * account. Matched on the account id, not only connection_id, so a connection
 * whose link was never recorded is still protected from cleanup.
 */
const LIVE_CONNECTION = `EXISTS (
  SELECT 1 FROM broker_connections AS b
   WHERE b.broker = 'metaapi' AND b.account_id = m.metaapi_account_id AND b.status <> 'disconnected')`;

// ------------------------------------------------------------------ errors

/** MetaApi's error codes for a failed add, in words the trader can act on. */
const ADD_ERRORS: Record<string, { message: string; refuseForHours: number }> = {
  E_AUTH: {
    message: "MetaTrader did not accept this login and password. Use the account's trading (master) password, not the investor password, and check the server name.",
    refuseForHours: 24,
  },
  E_SRV_NOT_FOUND: { message: "That server was not found. Choose it from the suggestions, exactly as your broker shows it.", refuseForHours: 24 },
  ERR_OTP_REQUIRED: { message: "This account asks for a one-time password at login. Turn that off with your broker, then try again.", refuseForHours: 1 },
  E_PASSWORD_CHANGE_REQUIRED: { message: "Your broker wants the password changed. Log in to MetaTrader once, change it, then connect with the new one.", refuseForHours: 24 },
  E_TRADING_ACCOUNT_DISABLED: { message: "Your broker has disabled this trading account.", refuseForHours: 24 },
  E_NO_SYMBOLS: { message: "This account has no markets set up. Check with your broker.", refuseForHours: 24 },
  E_SERVER_TIMEZONE: { message: "The broker's settings could not be detected just now. Try again in an hour.", refuseForHours: 1 },
  E_RESOURCE_SLOTS: { message: "This account needs more capacity than standard connections allow. Contact support.", refuseForHours: 24 },
};

function errorCode(body: { details?: unknown }) {
  const details = body.details;
  if (typeof details === "string") return details;
  if (details && typeof details === "object" && typeof (details as { code?: unknown }).code === "string") return (details as { code: string }).code;
  return null;
}

/** Server names MetaApi suggests alongside E_SRV_NOT_FOUND ({ broker: [servers] }). */
function suggestedServers(body: { details?: unknown }) {
  const byBroker = (body.details as { serversByBrokers?: Record<string, unknown> } | undefined)?.serversByBrokers;
  if (!byBroker || typeof byBroker !== "object") return [];
  return Object.values(byBroker).flatMap((list) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [])).slice(0, 20);
}

/** Retry-After as seconds or an HTTP date; kept between 5 seconds and 2 minutes. */
export function retryAfterSeconds(header: string | null, now = Date.now()) {
  if (!header) return 60;
  const seconds = Number(header);
  const value = Number.isFinite(seconds) ? seconds : (Date.parse(header) - now) / 1000;
  return Number.isFinite(value) ? Math.min(120, Math.max(5, Math.round(value))) : 60;
}

// ------------------------------------------------------------------ start

export type StartResult =
  | { status: "pending"; transactionId: string; retryAfterSeconds: number }
  | { status: "created"; accountId: string };

/** Adds the account at MetaApi, or reports that MetaApi is still working on it. */
export async function startManagedAccount(db: Db, userId: string, input: StartInput, fetchImpl: typeof fetch = fetch): Promise<StartResult> {
  const token = requireToken();
  const details = cleanInput(input);

  const hash = attemptHash(details.platform, details.server, details.login, details.password);

  // This trader added the same MT account before.
  const existing = await db.query<{ metaapi_account_id: string; details_hash: string | null; connected: boolean }>(
    `SELECT m.metaapi_account_id, m.details_hash, ${LIVE_CONNECTION} AS connected
       FROM metaapi_managed_accounts AS m
      WHERE m.user_id = $1 AND m.platform = $2 AND m.login = $3 AND lower(m.server) = lower($4) AND m.removed_at IS NULL
      LIMIT 1`,
    [userId, details.platform, details.login, details.server],
  );
  const earlier = existing.rows[0];
  if (earlier?.connected) {
    throw new ManagedAccountError("already_connected", "This MetaTrader account is already connected. You'll find it under Broker connections.", 409);
  }
  if (earlier) {
    // An unfinished earlier try: with the same details it is picked up again;
    // with different ones (a corrected password) it can never sign in, so it is replaced.
    if (earlier.details_hash === hash) return { status: "created", accountId: earlier.metaapi_account_id };
    await removeManagedAccount(db, earlier.metaapi_account_id, fetchImpl).catch(() => {});
  }

  const active = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM metaapi_managed_accounts WHERE user_id = $1 AND removed_at IS NULL",
    [userId],
  );
  const allowed = input.maxAccounts ?? maxAccountsPerUser();
  if (Number(active.rows[0]?.count ?? 0) >= allowed) {
    throw new ManagedAccountError("limit", `Your plan includes ${allowed} MetaTrader ${allowed === 1 ? "account" : "accounts"} connected by login. Disconnect one in Settings to add another.`, 409);
  }

  // The same details failed recently: refuse without asking MetaApi again.
  const failed = await db.query<{ code: string; hours: string }>(
    "SELECT code, (EXTRACT(EPOCH FROM now() - created_at) / 3600)::text AS hours FROM metaapi_failed_attempts WHERE attempt_hash = $1",
    [hash],
  );
  const previous = failed.rows[0];
  if (previous && Number(previous.hours) < (ADD_ERRORS[previous.code]?.refuseForHours ?? 24)) {
    throw new ManagedAccountError(
      previous.code,
      `${ADD_ERRORS[previous.code]?.message ?? "These details failed recently."} These exact details already failed, so change them before trying again.`,
      409,
    );
  }
  const failures = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM metaapi_failed_attempts WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
    [userId],
  );
  if (Number(failures.rows[0]?.count ?? 0) >= FAILURES_PER_HOUR) {
    throw new ManagedAccountError("rate_limited", "Too many failed attempts. Check your MT login, password and server, then try again in an hour.", 429);
  }

  let response: Response;
  try {
    response = await fetchImpl(`${PROVISIONING}/users/current/accounts`, {
      method: "POST",
      headers: { "auth-token": token, "transaction-id": details.transactionId, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        name: `CorraTrade ${details.login}`,
        login: details.login,
        password: details.password,
        server: details.server,
        platform: details.platform,
        magic: 0,
        type: "cloud-g2",
        tags: ["corratrade", input.environment, instanceTag()],
        ...(input.brokerName ? { keywords: [input.brokerName] } : {}),
      }),
      signal: AbortSignal.timeout(CREATE_WAIT_MS),
    });
  } catch (error) {
    // MetaApi can take a while to sign in to a broker the first time, and a
    // slow answer is not a failure. The same transaction id is safe to send
    // again: MetaApi answers with the outcome of the first request instead of
    // adding a second account. So the caller is told to retry shortly.
    console.warn("MetaApi did not answer the account add in time", error instanceof Error ? error.name : error);
    return { status: "pending", transactionId: details.transactionId, retryAfterSeconds: 10 };
  }
  const body = (await response.json().catch(() => ({}))) as { id?: string; details?: unknown; message?: string };

  if (response.status === 202) {
    return { status: "pending", transactionId: details.transactionId, retryAfterSeconds: retryAfterSeconds(response.headers.get("retry-after")) };
  }
  if (response.status === 201 || (response.ok && body.id)) {
    if (!body.id) throw new ManagedAccountError("unavailable", "MetaApi added the account without an id. Try again.", 503);
    await db.query(
      `INSERT INTO metaapi_managed_accounts (metaapi_account_id, user_id, environment, platform, login, server, details_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (metaapi_account_id) DO NOTHING`,
      [body.id, userId, input.environment, details.platform, details.login, details.server, hash],
    );
    return { status: "created", accountId: body.id };
  }
  if (response.status === 401 || response.status === 403) {
    // The site's own token was refused: not something the trader can fix.
    console.error("MetaApi refused the platform token", response.status);
    throw new ManagedAccountError("unavailable", "Connecting with a MetaTrader login is not working on this site right now. Please try again later.", 503);
  }
  if (response.status === 429) throw new ManagedAccountError("rate_limited", "MetaApi is busy. Try again in a minute.", 429);

  const code = errorCode(body);
  const known = code ? ADD_ERRORS[code] : undefined;
  if (code && known) {
    await db.query(
      `INSERT INTO metaapi_failed_attempts (attempt_hash, user_id, code) VALUES ($1, $2, $3)
       ON CONFLICT (attempt_hash) DO UPDATE SET code = EXCLUDED.code, created_at = now()`,
      [hash, userId, code],
    );
    throw new ManagedAccountError(code, known.message, 400, code === "E_SRV_NOT_FOUND" ? suggestedServers(body) : []);
  }
  throw new ManagedAccountError("rejected", `MetaApi could not add the account${body.message ? `: ${body.message.slice(0, 200)}` : "."}`, response.status >= 500 ? 503 : 400);
}

// ------------------------------------------------------------------ status

type ManagedRow = {
  metaapi_account_id: string;
  user_id: string | null;
  environment: Environment;
  platform: MtPlatform;
  login: string;
  server: string;
  region: string | null;
  connection_id: string | null;
};

async function ownedRow(db: Db, userId: string, accountId: string) {
  const result = await db.query<ManagedRow>(
    "SELECT * FROM metaapi_managed_accounts WHERE metaapi_account_id = $1 AND user_id = $2 AND removed_at IS NULL",
    [accountId, userId],
  );
  const row = result.rows[0];
  if (!row) throw new ManagedAccountError("not_found", "That MetaTrader account is not being connected. Start again.", 404);
  return row;
}

export type ManagedStatus =
  | { status: "deploying" | "connecting" }
  | { status: "ready"; account: { login: string; server: string; currency: string; balance: number; demo: boolean } };

type ProvisionedAccount = { state?: string; connectionStatus?: string; region?: string };

/** Where the account is: starting up, connecting to the broker, or ready with its balance. */
export async function managedAccountStatus(db: Db, userId: string, accountId: string, fetchImpl: typeof fetch = fetch): Promise<ManagedStatus> {
  const token = requireToken();
  const row = await ownedRow(db, userId, accountId);
  const account = await call<ProvisionedAccount>(fetchImpl, token, `${PROVISIONING}/users/current/accounts/${encodeURIComponent(accountId)}`).catch(rethrow);

  if (account.state === "DEPLOY_FAILED") {
    throw new ManagedAccountError("deploy_failed", "MetaApi could not start this account. Check the login and server, then try again.", 400);
  }
  if (account.state === "CREATED" || account.state === "UNDEPLOYED") {
    await call(fetchImpl, token, `${PROVISIONING}/users/current/accounts/${encodeURIComponent(accountId)}/deploy`, { method: "POST" }).catch(rethrow);
    return { status: "deploying" };
  }
  if (account.state !== "DEPLOYED") return { status: "deploying" };
  if (account.connectionStatus !== "CONNECTED") return { status: "connecting" };

  const region = account.region || row.region || "new-york";
  if (region !== row.region) await db.query("UPDATE metaapi_managed_accounts SET region = $2 WHERE metaapi_account_id = $1", [accountId, region]);
  const info = await call<{ balance: number; currency: string; type?: string }>(
    fetchImpl, token, `${clientHost(region)}/users/current/accounts/${encodeURIComponent(accountId)}/account-information`,
  ).catch(rethrow);
  const demo = info.type === "ACCOUNT_TRADE_MODE_DEMO" || info.type === "ACCOUNT_TRADE_MODE_CONTEST";
  return { status: "ready", account: { login: row.login, server: row.server, currency: info.currency, balance: info.balance, demo } };
}

/** MetaApi errors while checking become trader-facing errors; the platform token is never echoed. */
function rethrow(error: unknown): never {
  if (error instanceof BrokerError) {
    if (/HTTP 404/.test(error.message)) throw new ManagedAccountError("not_found", "This account no longer exists at MetaApi. Start again.", 404);
    if (error.code === "auth") throw new ManagedAccountError("unavailable", "Connecting with a MetaTrader login is not working on this site right now. Please try again later.", 503);
    throw new ManagedAccountError(error.code, error.message, error.retryable ? 503 : 400);
  }
  throw error;
}

// ------------------------------------------------------------------ finish

/**
 * Checks the account is ready and of the chosen kind (practice or live, not a
 * cent account). Returns what a broker connection needs. Refusals remove the
 * account at MetaApi, so it does not stay on the bill.
 */
export async function readyManagedAccount(db: Db, userId: string, accountId: string, environment: Environment, fetchImpl: typeof fetch = fetch) {
  const status = await managedAccountStatus(db, userId, accountId, fetchImpl);
  if (status.status !== "ready") throw new ManagedAccountError("not_ready", "The account is still connecting to your broker. Wait a moment.", 409);
  const refuse = async (code: string, message: string) => {
    await removeManagedAccount(db, accountId, fetchImpl).catch(() => {});
    throw new ManagedAccountError(code, message, 400);
  };
  if ((environment === "practice") !== status.account.demo) {
    // Kept: the trader switches Practice/Live and connects again without adding it twice.
    throw new ManagedAccountError("environment", environment === "practice"
      ? "This is a real-money account. Choose Live and connect again, or use a demo account for practice."
      : "This is a demo account. Choose Practice and connect again.", 400);
  }
  if (isCentCurrency(status.account.currency)) {
    await refuse("cent", "This is a cent account (balance in USC). Orders are sized in a real currency, so cent accounts can't be used. Use a standard, raw or zero-spread account.");
  }
  const row = await ownedRow(db, userId, accountId);
  return { row, account: status.account, credentials: { managed: "1", region: row.region ?? "new-york" } };
}

export async function linkManagedAccount(db: Db, accountId: string, connectionId: string) {
  await db.query("UPDATE metaapi_managed_accounts SET connection_id = $2 WHERE metaapi_account_id = $1", [accountId, connectionId]);
}

// ------------------------------------------------------------------ removal

/** Deletes the account at MetaApi (undeploying it first if needed) and records that it is gone. */
export async function removeManagedAccount(db: Db, accountId: string, fetchImpl: typeof fetch = fetch) {
  const token = requireToken();
  const url = `${PROVISIONING}/users/current/accounts/${encodeURIComponent(accountId)}`;
  try {
    await call(fetchImpl, token, url, { method: "DELETE" });
  } catch (error) {
    // Already gone at MetaApi: just record it.
    if (!(error instanceof BrokerError && /HTTP 404/.test(error.message))) {
      // Some states refuse deletion while deployed; undeploy now and let the cleanup job delete it later.
      await call(fetchImpl, token, `${url}/undeploy`, { method: "POST" }).catch(() => {});
      throw error;
    }
  }
  await db.query("UPDATE metaapi_managed_accounts SET removed_at = now() WHERE metaapi_account_id = $1", [accountId]);
}

/** A trader gave up connecting: remove the account unless it already became a connection. */
export async function cancelManagedAccount(db: Db, userId: string, accountId: string, fetchImpl: typeof fetch = fetch) {
  await ownedRow(db, userId, accountId);
  const used = await db.query<{ connected: boolean }>(`SELECT ${LIVE_CONNECTION} AS connected FROM metaapi_managed_accounts AS m WHERE m.metaapi_account_id = $1`, [accountId]);
  if (used.rows[0]?.connected) return;
  await removeManagedAccount(db, accountId, fetchImpl);
}

/** When a broker connection is disconnected, its managed account (if any) is removed at MetaApi. */
export async function removeForConnection(db: Db, connectionId: string, fetchImpl: typeof fetch = fetch) {
  const rows = await db.query<{ metaapi_account_id: string }>(
    "SELECT metaapi_account_id FROM metaapi_managed_accounts WHERE connection_id = $1 AND removed_at IS NULL",
    [connectionId],
  );
  for (const row of rows.rows) await removeManagedAccount(db, row.metaapi_account_id, fetchImpl);
  return rows.rows.length;
}

/**
 * The cleanup job: removes accounts no broker connection uses (never finished
 * within the hour, or disconnected) and those whose trader was deleted, and
 * drops failed-attempt records older than a day.
 */
export async function cleanupManagedAccounts(db: Db, fetchImpl: typeof fetch = fetch) {
  if (!managedAvailable()) return { removed: 0, failed: 0, untracked: 0, skipped: "METAAPI_TOKEN is not set" };
  const stale = await db.query<{ metaapi_account_id: string }>(
    `SELECT m.metaapi_account_id FROM metaapi_managed_accounts AS m
      WHERE m.removed_at IS NULL
        AND (m.user_id IS NULL
             OR (NOT ${LIVE_CONNECTION} AND m.created_at < now() - make_interval(mins => $1)))
      LIMIT 50`,
    [ABANDONED_AFTER_MINUTES],
  );
  let removed = 0;
  let failed = 0;
  for (const row of stale.rows) {
    try {
      await removeManagedAccount(db, row.metaapi_account_id, fetchImpl);
      removed += 1;
    } catch {
      failed += 1;
    }
  }
  // Accounts MetaApi created that this site never recorded: a slow add whose
  // answer was lost (the trader closed the form while it was retrying). Only
  // accounts carrying this database's tag are considered, so the owner's own
  // accounts and another site's (sharing the token) are never touched.
  const orphans = await untrackedAccounts(db, fetchImpl);
  for (const id of orphans) {
    try {
      await call(fetchImpl, requireToken(), `${PROVISIONING}/users/current/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
      removed += 1;
    } catch {
      failed += 1;
    }
  }
  await db.query("DELETE FROM metaapi_failed_attempts WHERE created_at < now() - interval '1 day'");
  return { removed, failed, untracked: orphans.length };
}

/** Accounts this database's site tagged at MetaApi, older than the abandon window, with no live record here. */
async function untrackedAccounts(db: Db, fetchImpl: typeof fetch) {
  const listed = await call<Array<{ _id?: string; tags?: string[]; createdAt?: string }>>(
    fetchImpl, requireToken(), `${PROVISIONING}/users/current/accounts?limit=1000`,
  ).catch(() => []);
  const cutoff = Date.now() - ABANDONED_AFTER_MINUTES * 60_000;
  const candidates = (Array.isArray(listed) ? listed : []).filter((account) =>
    typeof account._id === "string" && account.tags?.includes("corratrade") && account.tags.includes(instanceTag()) && Date.parse(account.createdAt ?? "") < cutoff,
  );
  if (candidates.length === 0) return [];
  const known = await db.query<{ metaapi_account_id: string }>(
    "SELECT metaapi_account_id FROM metaapi_managed_accounts WHERE metaapi_account_id = ANY($1::text[]) AND removed_at IS NULL",
    [candidates.map((account) => account._id!)],
  );
  const tracked = new Set(known.rows.map((row) => row.metaapi_account_id));
  return candidates.map((account) => account._id!).filter((id) => !tracked.has(id)).slice(0, 50);
}

// ------------------------------------------------------------------ servers

/** Server names matching what the trader typed, for the connect form's suggestions. */
export async function searchServers(platform: MtPlatform, query: string, fetchImpl: typeof fetch = fetch) {
  const token = requireToken();
  const text = query.trim();
  if (text.length < 2) return [];
  const version = platform === "mt4" ? 4 : 5;
  const found = await call<Record<string, unknown>>(
    fetchImpl, token, `${PROVISIONING}/known-mt-servers/${version}/search?query=${encodeURIComponent(text.slice(0, 60))}`,
  ).catch(() => ({}));
  const servers = Object.values(found).flatMap((list) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []));
  return [...new Set(servers)].slice(0, 30);
}
