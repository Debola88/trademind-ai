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

export type BrokersOverview = {
  brokers: BrokerCatalogItem[];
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
  connect: (input: ConnectInput & { accountId: string }) =>
    apiCall<{ connection: ConnectionView; marketsFound: number }>("/api/brokers/connections", { method: "POST", body: input }),
  updateSymbols: (id: string, symbolMap: Record<string, string>) =>
    apiCall<{ connection: ConnectionView }>(`/api/brokers/connections/${id}`, { method: "PATCH", body: { symbolMap } }),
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
