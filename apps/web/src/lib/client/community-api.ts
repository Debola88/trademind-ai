import type { ChannelView, ConnectionState, Me, MessageView, ShareableTrade, TradeAttachment, TradeRef } from "@trademind/api/lib/community/store";
import { apiCall } from "./http";

export type { ChannelView, ConnectionState, Me, MessageView, ShareableTrade, TradeAttachment, TradeRef };

export type StrategyAttachment = {
  type: "strategy";
  name: string;
  entryTimeframe: string;
  definition: unknown;
  test: { tradeCount: number | null; avgR: number | null; profitFactor: number | null; gatePassed: boolean | null; testedAt: string } | null;
};

export type Profile = {
  username: string;
  displayName: string | null;
  bio: string | null;
  joinedAt: string;
  connection: ConnectionState;
  sharedStrategies: Array<{ messageId: string; channelId: string; name: string; entryTimeframe: string; test: StrategyAttachment["test"]; sharedAt: string }>;
};

export type Person = { username: string; displayName: string | null };
export type Report = { id: string; reason: string; detail: string | null; createdAt: string; messageId: string | null; channelId: string | null; body: string | null; reported: string | null; reporter: string | null };

export const communityApi = {
  me: () => apiCall<{ me: Me }>("/api/community/me"),
  updateMe: (input: { username?: string; displayName?: string | null; bio?: string | null }) => apiCall<{ me: Me }>("/api/community/me", { method: "POST", body: input }),
  channels: () => apiCall<{ channels: ChannelView[] }>("/api/community/channels"),
  messages: (channelId: string, query: { after?: string; before?: string } = {}) => {
    const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value) as Array<[string, string]>);
    return apiCall<{ messages: MessageView[] }>(`/api/community/channels/${channelId}/messages${params.size ? `?${params}` : ""}`);
  },
  post: (channelId: string, input: { body: string; replyTo?: string | null; shareStrategyId?: string | null; shareTrade?: TradeRef | null }) =>
    apiCall<{ id: string; createdAt: string }>(`/api/community/channels/${channelId}/messages`, { method: "POST", body: input }),
  trades: () => apiCall<{ trades: ShareableTrade[] }>("/api/community/trades"),
  read: (channelId: string) => apiCall<{ success: true }>(`/api/community/channels/${channelId}/read`, { method: "POST" }),
  messageAction: (id: string, input: { action: "edit"; body: string } | { action: "delete" } | { action: "report"; reason: string; detail?: string } | { action: "copy" }) =>
    apiCall<{ success?: true; strategy?: { id: string } }>(`/api/community/messages/${id}`, { method: "POST", body: input }),
  profile: (username: string) => apiCall<{ profile: Profile }>(`/api/community/users/${encodeURIComponent(username)}`),
  people: () => apiCall<{ connected: Person[]; incoming: Person[]; outgoing: Person[] }>("/api/community/people"),
  person: (username: string, action: "request" | "accept" | "decline" | "remove" | "block" | "unblock" | "message") =>
    apiCall<{ connection?: ConnectionState; channelId?: string }>("/api/community/people", { method: "POST", body: { username, action } }),
  reports: () => apiCall<{ reports: Report[] }>("/api/community/moderation"),
  moderate: (input: { reportId: string; action: "dismiss" | "delete" | "timeout" | "ban"; hours?: number }) =>
    apiCall<{ success: true }>("/api/community/moderation", { method: "POST", body: input }),
};
