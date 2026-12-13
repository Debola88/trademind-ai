import type { ConnectionView } from "@trademind/api/lib/brokers/connections-store";
import type { OrderView } from "../server/broker-flows";
import { apiCall } from "./http";

export type { ConnectionView, OrderView };

export type BrokerCatalogItem = {
  id: string;
  name: string;
  description: string;
  environments: Array<"practice" | "live">;
  fields: Array<{ name: string; label: string; secret: boolean; help: string; optional?: boolean }>;
  oauth: boolean;
  available: boolean;
};

/** A broker traders know by name, and the connections (adapters) that reach it. */
export type DirectoryBroker = {
  id: string;
  name: string;
  aliases: string[];
  platforms: Array<"mt4" | "mt5" | "ctrader" | "api">;
  routes: string[];
  note?: string;
  steps: Record<string, string[]>;
};

export type BrokersOverview = {
  brokers: BrokerCatalogItem[];
  directory: DirectoryBroker[];
  /** True when traders can connect MetaTrader with just their login (the site's own MetaApi). */
  metatraderLogin?: boolean;
  /** This user's plan includes MetaTrader by login (Pro). */
  metatraderLoginAllowed?: boolean;
  connections: ConnectionView[];
  liveEnabled: boolean;
  halted: boolean;
  plan: "free" | "pro";
  /** When the free Pro trial ends, if the account had one. */
  trialEndsAt?: string | null;
  admin?: boolean;
};

export type BrokerAccountChoice = { id: string; label: string; currency: string; balance: number };

type ConnectInput = { broker: string; environment: "practice" | "live"; credentials: Record<string, string> };

export const brokersApi = {
  overview: () => apiCall<BrokersOverview>("/api/brokers"),
  accounts: (input: ConnectInput) => apiCall<{ accounts: BrokerAccountChoice[] }>("/api/brokers/accounts", { method: "POST", body: input }),
  connect: (input: ConnectInput & { accountId: string; directoryId?: string }) =>
    apiCall<{ connection: ConnectionView; marketsFound: number }>("/api/brokers/connections", { method: "POST", body: input }),
  updateSymbols: (id: string, symbolMap: Record<string, string>) =>
    apiCall<{ connection: ConnectionView }>(`/api/brokers/connections/${id}`, { method: "PATCH", body: { symbolMap } }),
  /** MetaTrader by login: add the account (202 = MetaApi is still working, retry with the same transactionId). */
  startMetaTrader: (input: { platform: "mt4" | "mt5"; server: string; login: string; password: string; environment: "practice" | "live"; transactionId?: string; directoryId?: string }) =>
    apiCall<{ status: "pending"; transactionId: string; retryAfterSeconds: number } | { status: "created"; accountId: string }>("/api/brokers/metatrader", { method: "POST", body: input }),
  metaTraderStatus: (id: string) =>
    apiCall<{ status: "deploying" | "connecting" } | { status: "ready"; account: { login: string; server: string; currency: string; balance: number; demo: boolean } }>(`/api/brokers/metatrader/${encodeURIComponent(id)}`),
  finishMetaTrader: (id: string, input: { environment: "practice" | "live"; directoryId?: string }) =>
    apiCall<{ connection: ConnectionView; marketsFound: number }>(`/api/brokers/metatrader/${encodeURIComponent(id)}`, { method: "POST", body: input }),
  cancelMetaTrader: (id: string) => apiCall<{ success: true }>(`/api/brokers/metatrader/${encodeURIComponent(id)}`, { method: "DELETE" }),
  metaTraderServers: (platform: "mt4" | "mt5", query: string, signal?: AbortSignal) =>
    apiCall<{ servers: string[] }>(`/api/brokers/metatrader/servers?platform=${platform}&query=${encodeURIComponent(query)}`, { signal }),
  recheckMarkets: (id: string) =>
    apiCall<{ connection: ConnectionView; marketsFound: number; changes: Array<{ market: string; from: string | null; to: string | null }> }>(`/api/brokers/connections/${id}`, { method: "POST" }),
  disconnect: (id: string) => apiCall<{ success: true }>(`/api/brokers/connections/${id}`, { method: "DELETE" }),
  orders: (filter: "pending" | "open" | "recent") => apiCall<{ orders: OrderView[] }>(`/api/orders?filter=${filter}`),
  orderAction: (id: string, action: "approve" | "reject" | "close") => apiCall<{ success: true }>(`/api/orders/${id}`, { method: "POST", body: { action } }),
  halt: (closePositions: boolean) =>
    apiCall<{ halted: true; cancelled: number; closed: number; closeFailures: string[] }>("/api/trading/kill-switch", {
      method: "POST",
      body: { action: "halt", confirm: "STOP", closePositions },
    }),
  resume: () => apiCall<{ halted: false }>("/api/trading/kill-switch", { method: "POST", body: { action: "resume" } }),
};
