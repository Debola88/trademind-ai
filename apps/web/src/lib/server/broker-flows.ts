import type { AuthUser } from "@trademind/api/lib/auth";
import { brokerCatalog, getBroker } from "@trademind/api/lib/brokers/registry";
import { BROKER_DIRECTORY, brokerDirectory } from "@trademind/api/lib/brokers/directory";
import { disconnect, listConnections, openConnection, saveConnection, updateSymbolMap } from "@trademind/api/lib/brokers/connections-store";
import { BrokerError, type BrokerAdapter, type Connection, type Environment } from "@trademind/api/lib/brokers/types";
import { decideIntent, closeIntent, haltTrading, resumeTrading, tradingHalted } from "@trademind/api/lib/execution/service";
import { getPool } from "@trademind/api/lib/market-data-store";
import { isEnabled } from "@trademind/shared/flags";
import { proOnlyThroughTeam } from "@trademind/api/lib/team/store";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { isStaff } from "@trademind/shared/permissions";
import { isInstrumentSymbol } from "@trademind/shared/instruments/registry";
import { resolveSymbolMap } from "@trademind/api/lib/brokers/resolve";
import {
  ManagedAccountError,
  cancelManagedAccount,
  linkManagedAccount,
  managedAccountStatus,
  managedAvailable,
  readyManagedAccount,
  removeForConnection,
  searchServers,
  startManagedAccount,
} from "@trademind/api/lib/brokers/metaapi-managed";
import type { FlowResult } from "./account-flows";

// Broker connections, approvals, positions and the kill switch.

const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

const brokerProblem = (error: unknown): FlowResult => {
  if (error instanceof BrokerError) {
    const status = error.code === "auth" ? 401 : error.code === "unavailable" || error.code === "rate_limited" ? 503 : 400;
    const message = error.code === "auth" ? "The broker did not accept these details. Check them and try again." : error.message;
    return { status, body: { error: message, code: error.code } };
  }
  throw error;
};

function readConnectInput(body: unknown): { adapter: BrokerAdapter; environment: Environment; credentials: Record<string, string> } | FlowResult {
  const input = asObject(body);
  const adapter = typeof input.broker === "string" ? getBroker(input.broker) : null;
  if (!adapter || adapter.credentialFields.length === 0) return { status: 400, body: { error: "Choose a broker." } };
  const environment = input.environment === "live" ? "live" : input.environment === "practice" ? "practice" : null;
  if (!environment || !adapter.environments.includes(environment)) return { status: 400, body: { error: "Choose practice or live." } };
  if (environment === "live" && !isEnabled("liveExecution")) {
    return { status: 403, body: { error: "Live accounts cannot be connected yet. Connect a practice account to start." } };
  }
  const supplied = asObject(input.credentials);
  const credentials: Record<string, string> = {};
  for (const field of adapter.credentialFields) {
    const value = typeof supplied[field.name] === "string" ? (supplied[field.name] as string).trim() : "";
    if (!value && !field.optional) return { status: 400, body: { error: `Enter your ${field.label.toLowerCase()}.` } };
    if (value) credentials[field.name] = value.slice(0, 2000);
  }
  return { adapter, environment, credentials };
}

export async function brokersOverviewFlow(user: AuthUser): Promise<FlowResult> {
  const [connections, halted] = await Promise.all([listConnections(user.id), tradingHalted(user.id)]);
  return {
    status: 200,
    body: { brokers: brokerCatalog(), directory: brokerDirectory(), metatraderLogin: managedAvailable(), metatraderLoginAllowed: getEntitlements(user).limits.metatraderLogin, connections, liveEnabled: isEnabled("liveExecution"), halted, plan: user.plan, trialEndsAt: user.trialEndsAt ?? null, admin: isStaff(user) },
  };
}

/** Step 1 of connecting: check the details and list the accounts they can trade. Nothing is stored. */
export async function listBrokerAccountsFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const parsed = readConnectInput(body);
  if ("status" in parsed) return parsed;
  if (parsed.adapter.id === "metaapi") {
    const refusal = metaTraderLoginRefusal(user);
    if (refusal) return refusal;
  }
  if (parsed.environment === "live" && user.plan !== "pro") return { status: 403, body: { error: "Connecting a live account is part of the Pro plan." } };
  try {
    const accounts = await parsed.adapter.listAccounts(parsed.credentials, parsed.environment, fetch);
    if (accounts.length === 0) {
      return { status: 404, body: { error: `No ${parsed.environment === "live" ? "live" : "practice"} accounts were found for these details.` } };
    }
    return { status: 200, body: { accounts: accounts.map(({ credentials: _hidden, ...account }) => account) } };
  } catch (error) {
    return brokerProblem(error);
  }
}

/** The named broker chosen on the connect screen, when it is one that connects through this adapter. */
function brokerName(body: unknown, adapterId: string) {
  const id = asObject(body).directoryId;
  return BROKER_DIRECTORY.find((broker) => broker.id === id && broker.routes.some((route) => route === adapterId))?.name ?? null;
}

/** Step 2: store the chosen account, encrypted, with its symbols resolved. */
export async function saveBrokerConnectionFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const parsed = readConnectInput(body);
  if ("status" in parsed) return parsed;
  if (parsed.adapter.id === "metaapi") {
    const refusal = metaTraderLoginRefusal(user);
    if (refusal) return refusal;
  }
  if (parsed.environment === "live" && user.plan !== "pro") return { status: 403, body: { error: "Connecting a live account is part of the Pro plan." } };
  const accountId = asObject(body).accountId;
  if (typeof accountId !== "string" || !accountId) return { status: 400, body: { error: "Choose an account." } };
  try {
    const accounts = await parsed.adapter.listAccounts(parsed.credentials, parsed.environment, fetch);
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return { status: 404, body: { error: "That account is not available with these details." } };
    const credentials = { ...parsed.credentials, ...(account.credentials ?? {}) };
    const connection: Connection = { environment: parsed.environment, accountId: account.id, credentials, fetch };
    const symbolMap = await resolveSymbolMap(parsed.adapter, connection);
    const saved = await saveConnection({
      userId: user.id,
      broker: parsed.adapter.id,
      environment: parsed.environment,
      accountId: account.id,
      label: `${brokerName(body, parsed.adapter.id) ?? parsed.adapter.name} · ${account.label}`,
      currency: account.currency,
      credentials,
      symbolMap,
    });
    return { status: 201, body: { connection: saved, marketsFound: Object.keys(symbolMap).length } };
  } catch (error) {
    return brokerProblem(error);
  }
}

export async function updateConnectionFlow(user: AuthUser, id: string, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
  const map = asObject(input.symbolMap);
  const clean: Record<string, string> = {};
  for (const [symbol, value] of Object.entries(map)) {
    if (!isInstrumentSymbol(symbol)) return { status: 400, body: { error: `Unknown market ${symbol}.` } };
    if (typeof value === "string" && value.trim()) clean[symbol] = value.trim().slice(0, 80);
  }
  const updated = await updateSymbolMap(user.id, id, clean);
  return updated ? { status: 200, body: { connection: updated } } : { status: 404, body: { error: "That connection was not found." } };
}

/**
 * Matches a connected account's markets again (after the broker added
 * markets, or to correct a symbol mapped to the wrong instrument) and saves
 * the result. Answers with what changed.
 */
export async function recheckMarketsFlow(user: AuthUser, id: string): Promise<FlowResult> {
  const live = await openConnection(id);
  if (!live || live.userId !== user.id) return { status: 404, body: { error: "That connection was not found." } };
  try {
    const before = live.view.symbolMap;
    const after = await resolveSymbolMap(live.adapter, live.connection);
    const updated = await updateSymbolMap(user.id, id, after);
    if (!updated) return { status: 404, body: { error: "That connection was not found." } };
    const markets = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changes = [...markets]
      .filter((market) => before[market] !== after[market])
      .sort()
      .map((market) => ({ market, from: before[market] ?? null, to: after[market] ?? null }));
    return { status: 200, body: { connection: updated, marketsFound: Object.keys(after).length, changes } };
  } catch (error) {
    return brokerProblem(error);
  }
}

export async function disconnectFlow(user: AuthUser, id: string): Promise<FlowResult> {
  const open = await getPool().query("SELECT 1 FROM order_intents WHERE connection_id = $1 AND user_id = $2 AND state = 'open' LIMIT 1", [id, user.id]);
  if ((open.rowCount ?? 0) > 0) return { status: 409, body: { error: "Close the open positions on this account first, or use the kill switch." } };
  if (!(await disconnect(user.id, id))) return { status: 404, body: { error: "That connection was not found." } };
  // A MetaTrader account CorraTrade added for this trader is removed at MetaApi too.
  // If that fails now, the cleanup job retries it.
  await removeForConnection(getPool(), id).catch((error) => console.error("MetaApi account removal failed", error));
  return { status: 200, body: { success: true } };
}

// ---------------------------------------------------------------- MetaTrader by login

const managedProblem = (error: unknown): FlowResult => {
  if (error instanceof ManagedAccountError) {
    return { status: error.status, body: { error: error.message, code: error.code, ...(error.servers.length > 0 ? { servers: error.servers } : {}) } };
  }
  return brokerProblem(error);
};

/** Live accounts need the live switch and Pro, as for every other broker. */
function environmentGate(user: AuthUser, value: unknown): Environment | FlowResult {
  const environment = value === "live" ? "live" : value === "practice" ? "practice" : null;
  if (!environment) return { status: 400, body: { error: "Choose practice or live." } };
  if (environment === "live" && !isEnabled("liveExecution")) return { status: 403, body: { error: "Live accounts cannot be connected yet. Connect a practice account to start." } };
  if (environment === "live" && user.plan !== "pro") return { status: 403, body: { error: "Connecting a live account is part of the Pro plan." } };
  return environment;
}

/** How many logins by credentials the person may have: the plan's, or the smaller per-member one when their Pro comes only from a team. */
async function managedAccountCap(user: AuthUser) {
  const { limits } = getEntitlements(user);
  if (limits.metatraderAccounts <= limits.teamMemberMetatraderAccounts) return limits.metatraderAccounts;
  return (await proOnlyThroughTeam(user.id)) ? limits.teamMemberMetatraderAccounts : limits.metatraderAccounts;
}

const namedMetaTraderBroker = (id: unknown) => BROKER_DIRECTORY.find((broker) => broker.id === id && broker.routes.some((route) => route === "metaapi")) ?? null;
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Connecting MetaTrader at all (by login on CorraTrade's paid MetaApi, or with the trader's own token) is Pro only. */
const metaTraderLoginRefusal = (user: AuthUser): FlowResult | null =>
  getEntitlements(user).limits.metatraderLogin
    ? null
    : { status: 403, body: { error: "Connecting MetaTrader is part of Pro.", code: "PRO_FEATURE" } };

/** { platform, server, login, password, environment, transactionId?, directoryId? }: adds the account at MetaApi. 202 while MetaApi is still working. */
export async function startMetaTraderFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const refusal = metaTraderLoginRefusal(user);
  if (refusal) return refusal;
  const input = asObject(body);
  const environment = environmentGate(user, input.environment);
  if (typeof environment !== "string") return environment;
  try {
    const result = await startManagedAccount(getPool(), user.id, {
      platform: text(input.platform),
      server: text(input.server),
      login: text(input.login),
      password: text(input.password),
      environment,
      transactionId: text(input.transactionId) || undefined,
      brokerName: namedMetaTraderBroker(input.directoryId)?.name,
      maxAccounts: await managedAccountCap(user),
    });
    return { status: result.status === "pending" ? 202 : 201, body: result };
  } catch (error) {
    return managedProblem(error);
  }
}

/** Where an account being connected is: deploying, connecting, or ready with its balance. */
export async function metaTraderStatusFlow(user: AuthUser, id: string): Promise<FlowResult> {
  try {
    return { status: 200, body: await managedAccountStatus(getPool(), user.id, id) };
  } catch (error) {
    return managedProblem(error);
  }
}

/** { environment, directoryId? }: turns a ready account into a broker connection. */
export async function finishMetaTraderFlow(user: AuthUser, id: string, body: unknown): Promise<FlowResult> {
  // Checked again here: a plan can end between starting and finishing. Cancelling stays open to everyone.
  const refusal = metaTraderLoginRefusal(user);
  if (refusal) return refusal;
  const input = asObject(body);
  const environment = environmentGate(user, input.environment);
  if (typeof environment !== "string") return environment;
  const adapter = getBroker("metaapi");
  if (!adapter) return { status: 503, body: { error: "MetaTrader connections are unavailable." } };
  const db = getPool();
  try {
    const ready = await readyManagedAccount(db, user.id, id, environment);
    const connection: Connection = { environment, accountId: id, credentials: ready.credentials, fetch };
    const symbolMap = await resolveSymbolMap(adapter, connection);
    const name = namedMetaTraderBroker(input.directoryId)?.name ?? "MetaTrader";
    const saved = await saveConnection({
      userId: user.id,
      broker: "metaapi",
      environment,
      accountId: id,
      label: `${name} · ${ready.account.login} · ${ready.account.server}`,
      currency: ready.account.currency,
      credentials: ready.credentials,
      symbolMap,
    });
    await linkManagedAccount(db, id, saved.id);
    return { status: 201, body: { connection: saved, marketsFound: Object.keys(symbolMap).length } };
  } catch (error) {
    return managedProblem(error);
  }
}

/** The trader closed the form before finishing: the account is removed at MetaApi. */
export async function cancelMetaTraderFlow(user: AuthUser, id: string): Promise<FlowResult> {
  try {
    await cancelManagedAccount(getPool(), user.id, id);
    return { status: 200, body: { success: true } };
  } catch (error) {
    return managedProblem(error);
  }
}

/** ?platform=mt5&query=exness: server names for the form's suggestions. */
export async function metaTraderServersFlow(_user: AuthUser, params: URLSearchParams): Promise<FlowResult> {
  const platform = params.get("platform") === "mt4" ? "mt4" : "mt5";
  try {
    return { status: 200, body: { servers: await searchServers(platform, params.get("query") ?? "") } };
  } catch (error) {
    return managedProblem(error);
  }
}

// ---------------------------------------------------------------- orders

export type OrderView = {
  id: string;
  symbol: string;
  direction: "BUY" | "SELL";
  state: string;
  units: number;
  plannedEntry: number;
  stopLoss: number;
  takeProfit: number | null;
  riskAmount: number;
  accountCurrency: string;
  fillPrice: number | null;
  closePrice: number | null;
  realizedPnl: number | null;
  unrealizedPnl: number | null;
  exitReason: string | null;
  error: string | null;
  expiresAt: string | null;
  createdAt: string;
  filledAt: string | null;
  closedAt: string | null;
  strategyName: string | null;
  connectionLabel: string | null;
  environment: string | null;
};

export async function ordersFlow(user: AuthUser, filter: "pending" | "open" | "recent"): Promise<FlowResult> {
  const where = filter === "pending" ? "i.state = 'pending_approval'" : filter === "open" ? "i.state IN ('approved', 'submitted', 'open')" : "TRUE";
  const result = await getPool().query<{
    id: string; symbol: string; direction: "BUY" | "SELL"; state: string; units: string; planned_entry: string; stop_loss: string; take_profit: string | null;
    risk_amount: string; account_currency: string; fill_price: string | null; close_price: string | null; realized_pnl: string | null; exit_reason: string | null;
    error: string | null; expires_at: Date | null; created_at: Date; filled_at: Date | null; closed_at: Date | null; strategy_name: string | null;
    connection_label: string | null; environment: string | null; broker_position_id: string | null; connection_id: string | null;
  }>(
    `SELECT i.*, d.name AS strategy_name, c.label AS connection_label, c.environment
       FROM order_intents AS i
       LEFT JOIN strategy_deployments AS d ON d.id = i.deployment_id
       LEFT JOIN broker_connections AS c ON c.id = i.connection_id
      WHERE i.user_id = $1 AND ${where}
      ORDER BY i.created_at DESC LIMIT 100`,
    [user.id],
  );

  // Live P&L for open positions, one call per connection.
  const unrealized = new Map<string, number | null>();
  if (filter === "open") {
    const connectionIds = [...new Set(result.rows.filter((row) => row.state === "open" && row.connection_id).map((row) => row.connection_id!))];
    for (const connectionId of connectionIds) {
      const live = await openConnection(connectionId).catch(() => null);
      if (!live) continue;
      const positions = await live.adapter.listOpenPositions(live.connection).catch(() => []);
      positions.forEach((position) => unrealized.set(`${connectionId}:${position.positionId}`, position.unrealizedPnl));
    }
  }

  const number = (value: string | null) => (value === null ? null : Number(value));
  const orders: OrderView[] = result.rows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    direction: row.direction,
    state: row.state,
    units: Number(row.units),
    plannedEntry: Number(row.planned_entry),
    stopLoss: Number(row.stop_loss),
    takeProfit: number(row.take_profit),
    riskAmount: Number(row.risk_amount),
    accountCurrency: row.account_currency,
    fillPrice: number(row.fill_price),
    closePrice: number(row.close_price),
    realizedPnl: number(row.realized_pnl),
    unrealizedPnl: unrealized.get(`${row.connection_id}:${row.broker_position_id}`) ?? null,
    exitReason: row.exit_reason,
    error: row.error,
    expiresAt: row.expires_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    filledAt: row.filled_at?.toISOString() ?? null,
    closedAt: row.closed_at?.toISOString() ?? null,
    strategyName: row.strategy_name,
    connectionLabel: row.connection_label,
    environment: row.environment,
  }));
  return { status: 200, body: { orders } };
}

/** { action: "approve" | "reject" | "close" } */
export async function orderActionFlow(user: AuthUser, id: string, body: unknown): Promise<FlowResult> {
  const action = asObject(body).action;
  const db = getPool();
  if (action === "approve" || action === "reject") {
    const result = await decideIntent(db, user.id, id, action);
    return result.ok ? { status: 200, body: { success: true } } : { status: 409, body: { error: result.reason } };
  }
  if (action === "close") {
    const owned = await db.query("SELECT 1 FROM order_intents WHERE id = $1 AND user_id = $2", [id, user.id]);
    if ((owned.rowCount ?? 0) === 0) return { status: 404, body: { error: "That order was not found." } };
    const result = await closeIntent(db, id, "Closed by you");
    return result.ok ? { status: 200, body: { success: true } } : { status: 409, body: { error: result.reason } };
  }
  return { status: 400, body: { error: "Unknown action." } };
}

/** The kill switch: { action: "halt", confirm: "STOP", closePositions } or { action: "resume" }. */
export async function killSwitchFlow(user: AuthUser, body: unknown): Promise<FlowResult> {
  const input = asObject(body);
  const db = getPool();
  if (input.action === "halt") {
    if (input.confirm !== "STOP") return { status: 400, body: { error: "Type STOP to confirm." } };
    const result = await haltTrading(db, user.id, { closePositions: input.closePositions === true });
    return { status: 200, body: { halted: true, ...result } };
  }
  if (input.action === "resume") {
    await resumeTrading(db, user.id);
    return { status: 200, body: { halted: false } };
  }
  return { status: 400, body: { error: "Unknown action." } };
}
