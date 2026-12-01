import type { AuthUser } from "@trademind/api/lib/auth";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import {
  CommunityError,
  connect,
  copySharedStrategy,
  deleteMessage,
  editMessage,
  getMe,
  listChannels,
  listConnections,
  listMessages,
  listReports,
  markRead,
  moderate,
  openDirectMessage,
  postMessage,
  profile,
  report,
  setBlock,
  setProfile,
  listShareableTrades,
} from "@trademind/api/lib/community/store";
import { recordAdminAction } from "@trademind/api/lib/admin-audit";
import { adminRefusal } from "./http";
import { TesterError } from "@trademind/api/lib/tester-store";
import { isEnabled } from "@trademind/shared/flags";
import type { FlowResult } from "./account-flows";

// The community API, as flows: one switch check, one error mapping.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
const isTime = (value: string | null) => value !== null && Number.isFinite(Date.parse(value));

/** Runs a community action, turning its refusals into responses. */
async function run(work: () => Promise<FlowResult>): Promise<FlowResult> {
  if (!isEnabled("community")) return { status: 404, body: { error: "The community is not open yet." } };
  try {
    return await work();
  } catch (error) {
    if (error instanceof CommunityError) return { status: error.status, body: { error: error.message, code: error.code } };
    if (error instanceof TesterError) return { status: error.status, body: { error: error.message } };
    throw error;
  }
}

export const meFlow = (user: AuthUser) => run(async () => ({ status: 200, body: { me: await getMe(user.id) } }));

export const updateMeFlow = (user: AuthUser, body: unknown) =>
  run(async () => {
    const input = asObject(body);
    const me = await setProfile(user.id, {
      username: typeof input.username === "string" ? input.username : undefined,
      displayName: typeof input.displayName === "string" || input.displayName === null ? (input.displayName as string | null) : undefined,
      bio: typeof input.bio === "string" || input.bio === null ? (input.bio as string | null) : undefined,
    });
    return { status: 200, body: { me } };
  });

export const channelsFlow = (user: AuthUser) => run(async () => ({ status: 200, body: { channels: await listChannels(user.id) } }));

export const messagesFlow = (user: AuthUser, channelId: string, query: URLSearchParams) =>
  run(async () => {
    const after = query.get("after");
    const before = query.get("before");
    const messages = await listMessages(user.id, channelId, {
      after: isTime(after) ? after! : undefined,
      before: isTime(before) ? before! : undefined,
      limit: Number(query.get("limit")) || 50,
    });
    return { status: 200, body: { messages } };
  });

export const postFlow = (user: AuthUser, channelId: string, body: unknown) =>
  run(async () => {
    const input = asObject(body);
    const replyTo = typeof input.replyTo === "string" && UUID.test(input.replyTo) ? input.replyTo : null;
    const shareStrategyId = typeof input.shareStrategyId === "string" && UUID.test(input.shareStrategyId) ? input.shareStrategyId : null;
    const trade = asObject(input.shareTrade);
    const shareTrade =
      (trade.source === "paper" || trade.source === "broker") && typeof trade.id === "string" && UUID.test(trade.id)
        ? { source: trade.source as "paper" | "broker", id: trade.id }
        : null;
    const posted = await postMessage(user.id, channelId, { body: input.body ?? "", replyTo, shareStrategyId, shareTrade });
    return { status: 201, body: posted };
  });

/** The user's recent trades they could attach to a message. */
export const tradesFlow = (user: AuthUser) => run(async () => ({ status: 200, body: { trades: await listShareableTrades(user.id) } }));

export const readFlow = (user: AuthUser, channelId: string) =>
  run(async () => {
    await markRead(user.id, channelId);
    return { status: 200, body: { success: true } };
  });

/** { action: "edit", body } | { action: "delete" } | { action: "report", reason, detail } | { action: "copy" } */
export const messageActionFlow = (user: AuthUser, messageId: string, body: unknown) =>
  run(async () => {
    const input = asObject(body);
    if (input.action === "edit") await editMessage(user.id, messageId, input.body);
    else if (input.action === "delete") await deleteMessage(user.id, messageId);
    else if (input.action === "report") await report(user.id, { messageId, reason: input.reason, detail: input.detail });
    else if (input.action === "copy") {
      const strategy = await copySharedStrategy(user.id, messageId, getEntitlements(user).limits.savedStrategies);
      return { status: 201, body: { strategy } };
    } else return { status: 400, body: { error: "Unknown action." } };
    return { status: 200, body: { success: true } };
  });

export const profileFlow = (user: AuthUser, username: string) => run(async () => ({ status: 200, body: { profile: await profile(user.id, username) } }));

export const connectionsFlow = (user: AuthUser) => run(async () => ({ status: 200, body: await listConnections(user.id) }));

/** { username, action: "request" | "accept" | "decline" | "remove" | "block" | "unblock" | "message" } */
export const peopleActionFlow = (user: AuthUser, body: unknown) =>
  run(async () => {
    const input = asObject(body);
    const username = typeof input.username === "string" ? input.username : "";
    if (!username) return { status: 400, body: { error: "Say which trader." } };
    switch (input.action) {
      case "request":
      case "accept":
      case "decline":
      case "remove":
        return { status: 200, body: { connection: await connect(user.id, username, input.action) } };
      case "block":
      case "unblock":
        await setBlock(user.id, username, input.action === "block");
        return { status: 200, body: { connection: input.action === "block" ? "blocked" : "none" } };
      case "message":
        return { status: 200, body: { channelId: await openDirectMessage(user.id, username) } };
      default:
        return { status: 400, body: { error: "Unknown action." } };
    }
  });

export const reportsFlow = (user: AuthUser) =>
  run(async () => {
    if (user.role !== "admin") return { status: 403, body: { error: "Only moderators can see reports." } };
    const refusal = await adminRefusal(user);
    if (refusal) return refusal;
    return { status: 200, body: { reports: await listReports() } };
  });

export const moderateFlow = (user: AuthUser, body: unknown) =>
  run(async () => {
    const input = asObject(body);
    const action = input.action;
    if (typeof input.reportId !== "string" || !UUID.test(input.reportId) || !["dismiss", "delete", "timeout", "ban"].includes(action as string)) {
      return { status: 400, body: { error: "Choose a report and an action." } };
    }
    const refusal = await adminRefusal(user);
    if (refusal) return refusal;
    await moderate(user.id, {
      reportId: input.reportId,
      action: action as "dismiss" | "delete" | "timeout" | "ban",
      hours: typeof input.hours === "number" ? input.hours : undefined,
      reason: typeof input.reason === "string" ? input.reason.slice(0, 300) : undefined,
    });
    await recordAdminAction(user, { action: `community.${action as string}`, target: input.reportId, detail: { hours: input.hours ?? null, reason: input.reason ?? null } });
    return { status: 200, body: { success: true } };
  });
