// The community: profiles, channels, direct messages, connections, blocks,
// reports and moderation. Every rule a user could get around from the
// browser is enforced here.

import type { PoolClient } from "pg";
import {
  containsLink,
  extractMentions,
  isOnline,
  NEW_ACCOUNT_LINK_HOURS,
  normalizeUsername,
  POSTS_PER_MINUTE,
  prepareMessage,
  USERNAME_HOLD_DAYS,
  usernameProblem,
} from "@trademind/shared/community/rules";
import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { proPresetFor } from "@trademind/shared/strategy-dsl/pro-presets";
import { can } from "@trademind/shared/permissions";
import { getPool } from "../market-data-store";
import { markNotificationsReadForLink, notify, telegramText } from "../mail/notifications";
import { broadcastTelegram } from "../telegram/send";
import { createStrategy } from "../tester-store";

type Db = Pick<PoolClient, "query">;

export class CommunityError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "CommunityError";
  }
}

export type Me = { id: string; username: string | null; displayName: string | null; bio: string | null; isModerator: boolean; bannedUntil: string | null; joinedAt: string };

export async function getMe(userId: string, db: Db = getPool()): Promise<Me> {
  const result = await db.query<{ id: string; username: string | null; display_name: string | null; bio: string | null; role: string; community_banned_until: Date | null; created_at: Date; permissions: string[] | null }>(
    `SELECT id, username, display_name, bio, role, community_banned_until, created_at,
            (SELECT array_agg(permission) FROM staff_permissions WHERE user_id = auth_users.id) AS permissions
       FROM auth_users WHERE id = $1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) throw new CommunityError("Account not found.", 404);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio,
    // A moderator is the owner, or staff given "community.moderate".
    isModerator: can({ role: row.role, permissions: row.permissions ?? [] }, "community.moderate"),
    bannedUntil: row.community_banned_until && row.community_banned_until.getTime() > Date.now() ? row.community_banned_until.toISOString() : null,
    joinedAt: row.created_at.toISOString(),
  };
}

export type UsernameCheck = { username: string; available: boolean; problem: string | null };

/**
 * Whether `raw` can be the user's username: the format rules, then whether
 * another trader has it or is holding it after a recent change. The user's
 * own current username, and one they gave up themselves, count as available.
 */
export async function checkUsername(userId: string, raw: unknown, db: Db = getPool()): Promise<UsernameCheck> {
  const username = normalizeUsername(raw);
  const problem = usernameProblem(username);
  if (problem) return { username, available: false, problem };
  const result = await db.query<{ taken: boolean; held: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM auth_users WHERE username = $1 AND id <> $2) AS taken,
            EXISTS (SELECT 1 FROM username_holds WHERE username = $1 AND user_id <> $2 AND held_until > now()) AS held`,
    [username, userId],
  );
  const { taken, held } = result.rows[0] ?? { taken: false, held: false };
  if (taken) return { username, available: false, problem: "That username already exists." };
  if (held) return { username, available: false, problem: "That username was just given up by another trader and is not free yet." };
  return { username, available: true, problem: null };
}

export async function setProfile(
  userId: string,
  input: { username?: string; displayName?: string | null; bio?: string | null },
  db: Db = getPool(),
  /** Staff setting a username from the admin console are not held to the once-a-day limit. */
  { byStaff = false }: { byStaff?: boolean } = {},
) {
  const me = await getMe(userId, db);
  if (input.username !== undefined) {
    const check = await checkUsername(userId, input.username, db);
    if (!check.available) throw new CommunityError(check.problem ?? "That username cannot be used.", check.problem && /exists|given up/.test(check.problem) ? 409 : 400);
    const username = check.username;
    if (username !== me.username) {
      if (me.username && !byStaff) {
        // At most one change a day (choosing a first username is not limited).
        const recent = await db.query<{ recent: boolean }>(
          "SELECT username_changed_at > now() - interval '1 day' AS recent FROM auth_users WHERE id = $1",
          [userId],
        );
        if (recent.rows[0]?.recent) throw new CommunityError("You can change your username once a day. Try again tomorrow.", 429);
      }
      if (me.username) {
        // Hold the old name for its owner before giving it up, so nobody can take it in between.
        // Only the latest old name is held: changing again releases the earlier one.
        await db.query("DELETE FROM username_holds WHERE user_id = $1 AND username <> $2", [userId, me.username]);
        await db.query(
          `INSERT INTO username_holds (username, user_id, held_until) VALUES ($1, $2, now() + ($3 * interval '1 day'))
           ON CONFLICT (username) DO UPDATE SET user_id = EXCLUDED.user_id, held_until = EXCLUDED.held_until`,
          [me.username, userId, USERNAME_HOLD_DAYS],
        );
      }
      try {
        await db.query("UPDATE auth_users SET username = $2, username_changed_at = now() WHERE id = $1", [userId, username]);
      } catch (error) {
        // Someone took it between the check and the save.
        if ((error as { code?: string }).code === "23505") throw new CommunityError("That username already exists.", 409);
        throw error;
      }
    }
  }
  if (input.displayName !== undefined) {
    const value = input.displayName?.trim() || null;
    if (value && value.length > 40) throw new CommunityError("Display names are at most 40 characters.", 400);
    await db.query("UPDATE auth_users SET display_name = $2 WHERE id = $1", [userId, value]);
  }
  if (input.bio !== undefined) {
    const value = input.bio?.trim() || null;
    if (value && value.length > 280) throw new CommunityError("Bios are at most 280 characters.", 400);
    await db.query("UPDATE auth_users SET bio = $2 WHERE id = $1", [userId, value]);
  }
  return getMe(userId, db);
}

// ---------------------------------------------------------------- presence

export type Presence = { online: boolean; lastSeenAt: string | null };

const presenceOf = (lastSeen: Date | null): Presence => {
  const lastSeenAt = lastSeen?.toISOString() ?? null;
  return { online: isOnline(lastSeenAt), lastSeenAt };
};

/**
 * Records that the user is active. Called by a heartbeat while the app is
 * open; at most one write every 30 seconds per user.
 */
export async function touchPresence(userId: string, db: Db = getPool()) {
  await db.query(
    "UPDATE auth_users SET last_seen_at = now() WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 seconds')",
    [userId],
  );
  // One row per user per day they used the app, for active-user history.
  await db.query("INSERT INTO user_activity_days (user_id, day) VALUES ($1, (now() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING", [userId]);
}

async function requireUsername(db: Db, userId: string) {
  const me = await getMe(userId, db);
  if (!me.username) throw new CommunityError("Choose a username first.", 409, "USERNAME_REQUIRED");
  return me;
}

export async function findUser(username: string, db: Db = getPool()) {
  const result = await db.query<{ id: string; username: string; display_name: string | null; bio: string | null; created_at: Date; last_seen_at: Date | null }>(
    "SELECT id, username, display_name, bio, created_at, last_seen_at FROM auth_users WHERE username = $1 AND is_active = true",
    [normalizeUsername(username)],
  );
  return result.rows[0] ?? null;
}

/** True when either user has blocked the other. */
async function blockedBetween(db: Db, a: string, b: string) {
  const result = await db.query(
    "SELECT 1 FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1",
    [a, b],
  );
  return (result.rowCount ?? 0) > 0;
}

// ---------------------------------------------------------------- channels

export type ChannelView = {
  id: string;
  slug: string | null;
  name: string;
  kind: "public" | "dm";
  topic: string;
  readOnly: boolean;
  unread: number;
  otherUsername: string | null;
  /** The other person's status in a direct message, while you are connected. */
  otherPresence: Presence | null;
};

export async function listChannels(userId: string, db: Db = getPool()): Promise<ChannelView[]> {
  const result = await db.query<{ id: string; slug: string | null; name: string; kind: "public" | "dm"; topic: string; read_only: boolean; unread: string; other_username: string | null; other_seen: Date | null; other_connected: boolean | null }>(
    `SELECT c.id, c.slug, c.name, c.kind, c.topic, c.read_only,
            COALESCE((SELECT COUNT(*) FROM messages AS m
                       WHERE m.channel_id = c.id AND m.deleted_at IS NULL AND m.author_id <> $1
                         AND m.created_at > cm.last_read_at
                         AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $1 AND b.blocked_id = m.author_id)), 0)::text AS unread,
            dm.username AS other_username, dm.last_seen_at AS other_seen,
            EXISTS (SELECT 1 FROM user_connections AS uc
                     WHERE uc.status = 'accepted'
                       AND ((uc.requester_id = $1 AND uc.addressee_id = dm.id) OR (uc.requester_id = dm.id AND uc.addressee_id = $1))) AS other_connected
       FROM channels AS c
       LEFT JOIN LATERAL (
         SELECT u.id, u.username, u.last_seen_at FROM channel_members AS other JOIN auth_users AS u ON u.id = other.user_id
          WHERE c.kind = 'dm' AND other.channel_id = c.id AND other.user_id <> $1 LIMIT 1
       ) AS dm ON true
       LEFT JOIN channel_members AS cm ON cm.channel_id = c.id AND cm.user_id = $1
      -- Archived channels are hidden; their history is kept.
      WHERE (c.kind = 'public' AND c.archived_at IS NULL) OR (c.kind = 'dm' AND cm.user_id IS NOT NULL)
      ORDER BY c.kind DESC, c.position, c.created_at`,
    [userId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.kind === "dm" ? row.other_username ?? "Direct message" : row.name,
    kind: row.kind,
    topic: row.topic,
    readOnly: row.read_only,
    // A public channel the user never opened shows no unread badge.
    unread: Number(row.unread),
    otherUsername: row.other_username,
    otherPresence: row.kind === "dm" && row.other_connected ? presenceOf(row.other_seen) : null,
  }));
}

async function channelFor(db: Db, userId: string, channelId: string) {
  const result = await db.query<{ id: string; kind: "public" | "dm"; read_only: boolean; member: boolean }>(
    `SELECT c.id, c.kind, (c.read_only OR c.archived_at IS NOT NULL) AS read_only,
            EXISTS (SELECT 1 FROM channel_members WHERE channel_id = c.id AND user_id = $2) AS member
       FROM channels AS c WHERE c.id = $1`,
    [channelId, userId],
  );
  const channel = result.rows[0];
  if (!channel || (channel.kind === "dm" && !channel.member)) throw new CommunityError("That channel was not found.", 404);
  return channel;
}

export type MessageView = {
  id: string;
  channelId: string;
  author: { username: string; displayName: string | null };
  body: string;
  replyTo: string | null;
  attachment: unknown;
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
  mine: boolean;
};

/**
 * A shared strategy that is a Pro-only preset (shared before that was refused)
 * loses its rules for viewers without Pro; they see the name and results only.
 */
export function attachmentFor(attachment: unknown, viewerPro: boolean) {
  const value = attachment as { type?: string; definition?: unknown } | null;
  if (viewerPro || !value || value.type !== "strategy" || !proPresetFor(value.definition)) return attachment;
  return { ...value, definition: null, proOnly: true };
}

export async function listMessages(
  userId: string,
  channelId: string,
  { after, before, limit = 50, viewerPro = false }: { after?: string; before?: string; limit?: number; viewerPro?: boolean },
  db: Db = getPool(),
): Promise<MessageView[]> {
  await channelFor(db, userId, channelId);
  const result = await db.query<{ id: string; channel_id: string; author_id: string; username: string; display_name: string | null; body: string; reply_to: string | null; attachment: unknown; edited_at: Date | null; deleted_at: Date | null; created_at: Date }>(
    `SELECT m.id, m.channel_id, m.author_id, u.username, u.display_name, m.body, m.reply_to, m.attachment, m.edited_at, m.deleted_at, m.created_at
       FROM messages AS m JOIN auth_users AS u ON u.id = m.author_id
      WHERE m.channel_id = $1
        -- A deleted message is gone for everyone; the row is kept only for moderation.
        AND m.deleted_at IS NULL
        -- Clients send millisecond timestamps; Postgres keeps microseconds.
        AND ($2::timestamptz IS NULL OR date_trunc('milliseconds', m.created_at) > $2)
        AND ($3::timestamptz IS NULL OR date_trunc('milliseconds', m.created_at) < $3)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = $4 AND b.blocked_id = m.author_id)
      ORDER BY m.created_at DESC LIMIT $5`,
    [channelId, after ?? null, before ?? null, userId, Math.min(Math.max(limit, 1), 100)],
  );
  return result.rows.reverse().map((row) => ({
    id: row.id,
    channelId: row.channel_id,
    author: { username: row.username, displayName: row.display_name },
    body: row.body,
    replyTo: row.reply_to,
    attachment: attachmentFor(row.attachment, viewerPro),
    editedAt: row.edited_at?.toISOString() ?? null,
    deleted: false,
    createdAt: row.created_at.toISOString(),
    mine: row.author_id === userId,
  }));
}

/**
 * Ids of messages in a channel deleted after `since` (the server time of the
 * viewer's previous check), so screens already showing them can drop them.
 * Returns the server time to use as the next `since`.
 */
export async function deletedSince(userId: string, channelId: string, since: string, db: Db = getPool()) {
  await channelFor(db, userId, channelId);
  const result = await db.query<{ id: string; now: Date }>(
    `SELECT id, now() AS now FROM messages WHERE channel_id = $1 AND deleted_at > $2 ORDER BY deleted_at LIMIT 500`,
    [channelId, since],
  );
  const now = result.rows[0]?.now ?? (await db.query<{ now: Date }>("SELECT now() AS now")).rows[0].now;
  return { ids: result.rows.map((row) => row.id), serverTime: now.toISOString() };
}

export async function markRead(userId: string, channelId: string, db: Db = getPool()) {
  await channelFor(db, userId, channelId);
  await db.query(
    `INSERT INTO channel_members (channel_id, user_id) VALUES ($1, $2)
     ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = now()`,
    [channelId, userId],
  );
  // Opening a conversation also clears its bell items (messages, mentions, replies).
  await markNotificationsReadForLink(userId, `/community?channel=${channelId}`, db);
}

/** A frozen copy of a saved strategy for sharing: its rules and its latest test. */
/**
 * Results to show with a shared strategy, produced by the server itself
 * (see apps/web/src/lib/server/verified-test.ts). Never taken from a report a
 * browser sent. "unchecked": it has a test, but the server could not re-run it.
 */
export type SharedTest =
  | { test: { tradeCount: number | null; avgR: number | null; profitFactor: number | null; gatePassed: boolean | null; testedAt: string; verified: true }; reason?: never }
  | { test: null; reason: "untested" | "unchecked" };

/**
 * The user's own strategy if it may be shared, or a CommunityError saying why
 * not. Checked before anything slow (re-running its test) happens.
 */
export async function shareableStrategy(userId: string, strategyId: string, db: Db = getPool()) {
  const result = await db.query<{ name: string; definition: unknown }>("SELECT name, definition FROM tester_strategies WHERE id = $1 AND user_id = $2", [strategyId, userId]);
  const strategy = result.rows[0];
  if (!strategy) throw new CommunityError("That strategy was not found.", 404);
  const checked = validateStrategy(strategy.definition);
  if (!checked.valid) throw new CommunityError("Only valid strategies can be shared.", 400);
  // A message shows its rules to everyone in the channel, Free members included.
  const pro = proPresetFor(checked.definition);
  if (pro) throw new CommunityError(`"${pro.name}" is a Pro preset, so it can't be shared: only Pro accounts may see its rules.`, 403, "PRO_PRESET");
  return { name: strategy.name, definition: checked.definition };
}

async function strategyAttachment(db: Db, userId: string, strategyId: string, shared: SharedTest | undefined) {
  const strategy = await shareableStrategy(userId, strategyId, db);
  const checked = { definition: strategy.definition };
  return {
    type: "strategy" as const,
    name: strategy.name,
    entryTimeframe: checked.definition.entryTimeframe,
    definition: checked.definition,
    // Only results the server produced by running these exact rules itself.
    test: shared?.test ?? null,
    ...(shared?.reason === "unchecked" ? { testStatus: "unchecked" as const } : {}),
  };
}

// ---------------------------------------------------------------- shared trades

export type TradeSource = "paper" | "broker";
export type TradeRef = { source: TradeSource; id: string };

/**
 * A trade as shared in a message: a frozen snapshot of prices and the result
 * in R. Deliberately no money amounts or position sizes.
 */
export type TradeAttachment = {
  type: "trade";
  source: TradeSource;
  symbol: string;
  side: "long" | "short";
  status: "open" | "closed";
  entry: number;
  exit: number | null;
  stop: number;
  target: number | null;
  r: number | null;
  openedAt: string;
  closedAt: string | null;
  strategyName: string | null;
};

export type ShareableTrade = { source: TradeSource; id: string; symbol: string; side: "long" | "short"; status: "open" | "closed"; r: number | null; openedAt: string };

type TradeRow = {
  source: TradeSource; id: string; symbol: string; side: string; status: string; entry: string; exit: string | null; stop: string; target: string | null;
  pnl: string | null; risk: string | null; opened_at: Date; closed_at: Date | null; strategy_name: string | null;
};

// Only the user's own trades: paper trades in their own session (not the shared
// forward test) and broker orders that actually filled.
const OWN_TRADES_SQL = `
  SELECT 'paper' AS source, t.id, t.symbol, lower(t.side) AS side, lower(t.status) AS status,
         t.entry_price::text AS entry, CASE WHEN t.status = 'CLOSED' THEN COALESCE(t.close_price, t.current_price)::text END AS exit,
         t.stop_price::text AS stop, t.target_price::text AS target, t.pnl_usd::text AS pnl, t.risk_usd::text AS risk,
         t.opened_at, t.closed_at, d.name AS strategy_name
    FROM paper_trades AS t LEFT JOIN strategy_deployments AS d ON d.id = t.deployment_id
   WHERE t.session_id = $1
  UNION ALL
  SELECT 'broker', o.id, o.symbol, CASE WHEN o.direction = 'BUY' THEN 'long' ELSE 'short' END, CASE WHEN o.state = 'closed' THEN 'closed' ELSE 'open' END,
         o.fill_price::text, o.close_price::text, o.stop_loss::text, o.take_profit::text, o.realized_pnl::text, o.risk_amount::text,
         o.filled_at, o.closed_at, d.name
    FROM order_intents AS o LEFT JOIN strategy_deployments AS d ON d.id = o.deployment_id
   WHERE o.user_id = $1 AND o.fill_price IS NOT NULL AND o.state IN ('open', 'closed')`;

const rOf = (row: TradeRow) => (row.status === "closed" && row.pnl !== null && row.risk !== null && Number(row.risk) > 0 ? Number(row.pnl) / Number(row.risk) : null);

/** The user's most recent trades they could attach to a message. */
export async function listShareableTrades(userId: string, db: Db = getPool()): Promise<ShareableTrade[]> {
  const result = await db.query<TradeRow>(`SELECT * FROM (${OWN_TRADES_SQL}) AS trades ORDER BY opened_at DESC LIMIT 20`, [userId]);
  return result.rows.map((row) => ({
    source: row.source,
    id: row.id,
    symbol: row.symbol,
    side: row.side === "long" ? "long" : "short",
    status: row.status === "closed" ? "closed" : "open",
    r: rOf(row),
    openedAt: row.opened_at.toISOString(),
  }));
}

async function tradeAttachment(db: Db, userId: string, ref: TradeRef): Promise<TradeAttachment> {
  const result = await db.query<TradeRow>(`SELECT * FROM (${OWN_TRADES_SQL}) AS trades WHERE source = $2 AND id = $3`, [userId, ref.source, ref.id]);
  const row = result.rows[0];
  if (!row) throw new CommunityError("That trade was not found.", 404);
  return {
    type: "trade",
    source: row.source,
    symbol: row.symbol,
    side: row.side === "long" ? "long" : "short",
    status: row.status === "closed" ? "closed" : "open",
    entry: Number(row.entry),
    exit: row.exit === null ? null : Number(row.exit),
    stop: Number(row.stop),
    target: row.target === null ? null : Number(row.target),
    r: rOf(row),
    openedAt: row.opened_at.toISOString(),
    closedAt: row.closed_at?.toISOString() ?? null,
    strategyName: row.strategy_name,
  };
}

export async function postMessage(
  userId: string,
  channelId: string,
  input: { body: unknown; replyTo?: string | null; shareStrategyId?: string | null; shareTrade?: TradeRef | null; sharedTest?: SharedTest },
  db: Db = getPool(),
) {
  const me = await requireUsername(db, userId);
  if (me.bannedUntil) throw new CommunityError(`You cannot post until ${new Date(me.bannedUntil).toUTCString()}.`, 403);
  const channel = await channelFor(db, userId, channelId);
  if (channel.read_only && !me.isModerator) throw new CommunityError("Only the CorraTrade team posts in this channel.", 403);

  const prepared = prepareMessage(input.body);
  if (!prepared.ok) throw new CommunityError(prepared.error, 400);
  if (input.shareStrategyId && input.shareTrade) throw new CommunityError("Attach a strategy or a trade, not both.", 400);
  const attachment = input.shareStrategyId
    ? await strategyAttachment(db, userId, input.shareStrategyId, input.sharedTest)
    : input.shareTrade
      ? await tradeAttachment(db, userId, input.shareTrade)
      : null;
  if (!prepared.body && !attachment) throw new CommunityError("Write a message first.", 400);

  let otherMember: string | null = null;
  if (channel.kind === "dm") {
    const other = await db.query<{ user_id: string }>("SELECT user_id FROM channel_members WHERE channel_id = $1 AND user_id <> $2", [channelId, userId]);
    otherMember = other.rows[0]?.user_id ?? null;
    if (!otherMember || (await blockedBetween(db, userId, otherMember))) throw new CommunityError("You cannot message this person.", 403);
    // A removed or never-accepted connection ends direct messages.
    if ((await connectionState(db, userId, otherMember)) !== "connected") {
      throw new CommunityError("You are no longer connected with this trader. Connect again to message them.", 403);
    }
  }

  const recent = await db.query<{ count: string; joined: Date }>(
    `SELECT (SELECT COUNT(*) FROM messages WHERE author_id = $1 AND created_at > now() - interval '1 minute')::text AS count,
            (SELECT created_at FROM auth_users WHERE id = $1) AS joined`,
    [userId],
  );
  if (Number(recent.rows[0]?.count ?? 0) >= POSTS_PER_MINUTE) throw new CommunityError("You are posting quickly. Wait a moment and try again.", 429);
  const accountAgeHours = (Date.now() - new Date(recent.rows[0]?.joined ?? Date.now()).getTime()) / 3_600_000;
  if (accountAgeHours < NEW_ACCOUNT_LINK_HOURS && containsLink(prepared.body)) {
    throw new CommunityError("New accounts can post links after their first day. This keeps spam out.", 403);
  }

  let parentAuthor: string | null = null;
  if (input.replyTo) {
    const parent = await db.query<{ author_id: string; deleted_at: Date | null }>(
      "SELECT author_id, deleted_at FROM messages WHERE id = $1 AND channel_id = $2",
      [input.replyTo, channelId],
    );
    if (!parent.rows[0]) throw new CommunityError("The message you replied to is not in this channel.", 400);
    parentAuthor = parent.rows[0].deleted_at ? null : parent.rows[0].author_id;
  }

  const inserted = await db.query<{ id: string; created_at: Date }>(
    "INSERT INTO messages (channel_id, author_id, body, reply_to, attachment) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id, created_at",
    [channelId, userId, prepared.body, input.replyTo ?? null, attachment ? JSON.stringify(attachment) : null],
  );
  await markRead(userId, channelId, db);
  const messageId = inserted.rows[0].id;

  const link = `/community?channel=${channelId}`;
  const excerpt = (prepared.body || (attachment?.type === "trade" ? `Shared a ${attachment.symbol} trade` : `Shared a strategy: ${attachment?.name}`)).slice(0, 160);

  // A direct message: one bell item per conversation, counting new messages,
  // cleared when the conversation is opened. It covers mentions and replies
  // inside the conversation too, so those are not notified separately.
  if (channel.kind === "dm") {
    if (otherMember) {
      await notify(otherMember, {
        category: "community_digest",
        title: `New message from @${me.username}`,
        body: excerpt,
        link,
        dedupeKey: `dm:${channelId}`,
        group: { title: (count) => (count === 1 ? `New message from @${me.username}` : `${count} new messages from @${me.username}`) },
      }, db);
    }
    return { id: messageId, createdAt: inserted.rows[0].created_at.toISOString() };
  }

  // An announcement (a new post in a team-only channel) goes to Telegram for everyone who has it linked.
  // (channel.read_only also covers archived channels, so the channel itself is checked.)
  const teamOnly = channel.kind === "public" && !input.replyTo && prepared.body
    ? (await db.query<{ name: string }>("SELECT name FROM channels WHERE id = $1 AND read_only AND archived_at IS NULL", [channelId])).rows[0]
    : undefined;
  if (teamOnly) {
    const title = `📣 CorraTrade announcement · #${teamOnly.name}`;
    await broadcastTelegram(
      "product_updates",
      { text: telegramText({ title, body: prepared.body.slice(0, 3500), link }), dedupeKey: `announcement:${messageId}` },
      { skipUserId: userId, db },
    );
  }

  // Mentions notify people who can see the message and have not blocked the author.
  const mentioned = extractMentions(prepared.body).filter((name) => name !== me.username);
  const mentionedIds = new Set<string>();
  for (const name of mentioned) {
    const target = await findUser(name, db);
    if (!target || (await blockedBetween(db, userId, target.id))) continue;
    mentionedIds.add(target.id);
    await notify(target.id, {
      category: "community_digest",
      title: `@${me.username} mentioned you`,
      body: prepared.body.slice(0, 160),
      link: `/community?channel=${channelId}`,
      dedupeKey: `mention:${messageId}:${target.id}`,
      email: { template: "community-mention", variables: { fromUsername: me.username, channel: await channelName(db, channelId), excerpt: prepared.body.slice(0, 300), url: link } },
    }, db);
  }

  // A reply tells the author of the original message, unless it is their own
  // reply, they already got a mention for it, or either has blocked the other.
  if (parentAuthor && parentAuthor !== userId && !mentionedIds.has(parentAuthor) && !(await blockedBetween(db, userId, parentAuthor))) {
    await notify(parentAuthor, {
      category: "community_digest",
      title: `@${me.username} replied to your message`,
      body: excerpt,
      link,
      dedupeKey: `reply:${messageId}`,
    }, db);
  }
  return { id: messageId, createdAt: inserted.rows[0].created_at.toISOString() };
}

async function channelName(db: Db, channelId: string) {
  const result = await db.query<{ name: string }>("SELECT name FROM channels WHERE id = $1", [channelId]);
  return result.rows[0]?.name ?? "a channel";
}

export async function editMessage(userId: string, messageId: string, body: unknown, db: Db = getPool()) {
  const prepared = prepareMessage(body);
  if (!prepared.ok) throw new CommunityError(prepared.error, 400);
  const result = await db.query(
    "UPDATE messages SET body = $3, edited_at = now() WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL AND (char_length($3) > 0 OR attachment IS NOT NULL)",
    [messageId, userId, prepared.body],
  );
  if ((result.rowCount ?? 0) === 0) throw new CommunityError("You can only edit your own messages.", 403);
}

/** Authors delete their own messages; moderators delete anyone's (recorded). */
export async function deleteMessage(userId: string, messageId: string, db: Db = getPool()) {
  const me = await getMe(userId, db);
  const result = await db.query<{ author_id: string }>(
    `UPDATE messages SET deleted_at = now(), deleted_by = $2
      WHERE id = $1 AND deleted_at IS NULL AND (author_id = $2 OR $3) RETURNING author_id`,
    [messageId, userId, me.isModerator],
  );
  const row = result.rows[0];
  if (!row) throw new CommunityError("You can only delete your own messages.", 403);
  if (row.author_id !== userId) {
    await db.query("INSERT INTO moderation_actions (moderator_id, target_user_id, message_id, action) VALUES ($1, $2, $3, 'delete_message')", [userId, row.author_id, messageId]);
  }
}

// ---------------------------------------------------------------- people

export type ConnectionState = "none" | "requested" | "incoming" | "connected" | "blocked" | "self";

async function connectionState(db: Db, viewerId: string, otherId: string): Promise<ConnectionState> {
  if (viewerId === otherId) return "self";
  const blocked = await db.query("SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2", [viewerId, otherId]);
  if ((blocked.rowCount ?? 0) > 0) return "blocked";
  const result = await db.query<{ requester_id: string; status: string }>(
    "SELECT requester_id, status FROM user_connections WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)",
    [viewerId, otherId],
  );
  const row = result.rows[0];
  if (!row) return "none";
  if (row.status === "accepted") return "connected";
  return row.requester_id === viewerId ? "requested" : "incoming";
}

/** A public profile: who they are, what they shared, and how the viewer is connected to them. */
export async function profile(viewerId: string, username: string, db: Db = getPool()) {
  const user = await findUser(username, db);
  if (!user || (await blockedBy(db, user.id, viewerId))) throw new CommunityError("No trader with that username.", 404);
  const shared = await db.query<{ id: string; channel_id: string; attachment: { name: string; entryTimeframe: string; test: unknown }; created_at: Date }>(
    `SELECT m.id, m.channel_id, m.attachment, m.created_at FROM messages AS m JOIN channels AS c ON c.id = m.channel_id
      WHERE m.author_id = $1 AND c.kind = 'public' AND m.deleted_at IS NULL AND m.attachment->>'type' = 'strategy'
      ORDER BY m.created_at DESC LIMIT 10`,
    [user.id],
  );
  const connection = await connectionState(db, viewerId, user.id);
  return {
    username: user.username,
    displayName: user.display_name,
    bio: user.bio,
    joinedAt: user.created_at.toISOString(),
    connection,
    // Online status and last seen are shown only between connected traders.
    presence: connection === "connected" || connection === "self" ? presenceOf(user.last_seen_at) : null,
    sharedStrategies: shared.rows.map((row) => ({
      messageId: row.id,
      channelId: row.channel_id,
      name: row.attachment.name,
      entryTimeframe: row.attachment.entryTimeframe,
      test: row.attachment.test,
      sharedAt: row.created_at.toISOString(),
    })),
  };
}

async function blockedBy(db: Db, blockerId: string, blockedId: string) {
  const result = await db.query("SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2", [blockerId, blockedId]);
  return (result.rowCount ?? 0) > 0;
}

export async function connect(userId: string, username: string, action: "request" | "accept" | "decline" | "remove", db: Db = getPool()) {
  const me = await requireUsername(db, userId);
  const other = await findUser(username, db);
  if (!other || other.id === userId) throw new CommunityError("No trader with that username.", 404);
  if (await blockedBetween(db, userId, other.id)) throw new CommunityError("You cannot connect with this person.", 403);
  const state = await connectionState(db, userId, other.id);

  if (action === "request") {
    if (state === "connected" || state === "requested") return state;
    if (state === "incoming") return connect(userId, username, "accept", db);
    await db.query("INSERT INTO user_connections (requester_id, addressee_id, status) VALUES ($1, $2, 'requested') ON CONFLICT DO NOTHING", [userId, other.id]);
    await notify(other.id, {
      category: "community_digest",
      title: `@${me.username} wants to connect`,
      body: "Connected traders can message each other directly.",
      link: `/community?user=${me.username}`,
      dedupeKey: `connect:${userId}:${other.id}`,
      email: { template: "connection-request", variables: { fromUsername: me.username, url: `/community?user=${me.username}` } },
    }, db);
    return "requested";
  }
  if (action === "accept") {
    if (state !== "incoming") throw new CommunityError("There is no request from this person to accept.", 409);
    await db.query("UPDATE user_connections SET status = 'accepted', responded_at = now() WHERE requester_id = $1 AND addressee_id = $2", [other.id, userId]);
    await notify(other.id, { category: "community_digest", title: `@${me.username} accepted your request`, link: `/community?user=${me.username}`, dedupeKey: `connected:${other.id}:${userId}` }, db);
    return "connected";
  }
  // Declining a request and removing a connection both delete it.
  await db.query(
    "DELETE FROM user_connections WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)",
    [userId, other.id],
  );
  return "none";
}

export async function listConnections(userId: string, db: Db = getPool()) {
  const result = await db.query<{ username: string; display_name: string | null; status: string; incoming: boolean; last_seen_at: Date | null }>(
    `SELECT u.username, u.display_name, c.status, (c.addressee_id = $1) AS incoming, u.last_seen_at
       FROM user_connections AS c
       JOIN auth_users AS u ON u.id = CASE WHEN c.requester_id = $1 THEN c.addressee_id ELSE c.requester_id END
      WHERE (c.requester_id = $1 OR c.addressee_id = $1) AND u.username IS NOT NULL
      ORDER BY c.created_at DESC`,
    [userId],
  );
  const pick = (status: string, incoming?: boolean) =>
    result.rows
      .filter((row) => row.status === status && (incoming === undefined || row.incoming === incoming))
      .map((row) => ({
        username: row.username,
        displayName: row.display_name,
        // Only accepted connections see each other's status.
        presence: status === "accepted" ? presenceOf(row.last_seen_at) : null,
      }));
  const connected = pick("accepted");
  // Online first, then most recently seen.
  connected.sort((a, b) =>
    Number(b.presence?.online) - Number(a.presence?.online) ||
    (b.presence?.lastSeenAt ?? "").localeCompare(a.presence?.lastSeenAt ?? ""),
  );
  return { connected, incoming: pick("requested", true), outgoing: pick("requested", false) };
}

export type PersonResult = { username: string; displayName: string | null; connection: ConnectionState };

/**
 * Finds traders whose username (or display name) starts with `query`, so a
 * user can look someone up and send a connection request. People who blocked
 * the searcher are left out; nothing about anyone's activity is revealed.
 */
export async function searchPeople(userId: string, query: unknown, db: Db = getPool()): Promise<PersonResult[]> {
  await requireUsername(db, userId);
  const text = normalizeUsername(query).replace(/[^a-z0-9_ ]/g, "").slice(0, 40);
  if (text.length < 2) return [];
  // Escaped for LIKE: only letters, digits, underscores and spaces remain, and _ is a wildcard.
  const pattern = `${text.replace(/_/g, "\\_")}%`;
  const result = await db.query<{ id: string; username: string; display_name: string | null }>(
    `SELECT u.id, u.username, u.display_name FROM auth_users AS u
      WHERE u.username IS NOT NULL AND u.is_active = true AND u.id <> $1
        AND (u.username LIKE $2 OR lower(u.display_name) LIKE $2)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_id = u.id AND b.blocked_id = $1)
      ORDER BY (u.username = $3) DESC, length(u.username), u.username
      LIMIT 10`,
    [userId, pattern, text],
  );
  const people: PersonResult[] = [];
  for (const row of result.rows) {
    people.push({ username: row.username, displayName: row.display_name, connection: await connectionState(db, userId, row.id) });
  }
  return people;
}

/** The direct-message channel with a connected trader, created on first use. */
export async function openDirectMessage(userId: string, username: string, db: Db = getPool()) {
  await requireUsername(db, userId);
  const other = await findUser(username, db);
  if (!other || other.id === userId) throw new CommunityError("No trader with that username.", 404);
  if ((await connectionState(db, userId, other.id)) !== "connected") throw new CommunityError("Connect with this trader before messaging them.", 403);
  const existing = await db.query<{ id: string }>(
    `SELECT c.id FROM channels AS c
       JOIN channel_members AS a ON a.channel_id = c.id AND a.user_id = $1
       JOIN channel_members AS b ON b.channel_id = c.id AND b.user_id = $2
      WHERE c.kind = 'dm' LIMIT 1`,
    [userId, other.id],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const created = await db.query<{ id: string }>("INSERT INTO channels (name, kind) VALUES ('Direct message', 'dm') RETURNING id");
  const id = created.rows[0].id;
  await db.query("INSERT INTO channel_members (channel_id, user_id) VALUES ($1, $2), ($1, $3)", [id, userId, other.id]);
  return id;
}

export async function setBlock(userId: string, username: string, block: boolean, db: Db = getPool()) {
  const other = await findUser(username, db);
  if (!other || other.id === userId) throw new CommunityError("No trader with that username.", 404);
  if (block) {
    await db.query("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, other.id]);
    await db.query("DELETE FROM user_connections WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)", [userId, other.id]);
  } else {
    await db.query("DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2", [userId, other.id]);
  }
}

// ---------------------------------------------------------------- safety

const REASONS = ["spam", "abuse", "scam", "financial_promotion", "other"] as const;

export async function report(userId: string, input: { messageId: string; reason: unknown; detail?: unknown }, db: Db = getPool()) {
  if (!REASONS.includes(input.reason as (typeof REASONS)[number])) throw new CommunityError("Choose a reason.", 400);
  const message = await db.query<{ author_id: string; channel_id: string }>("SELECT author_id, channel_id FROM messages WHERE id = $1", [input.messageId]);
  const row = message.rows[0];
  if (!row) throw new CommunityError("That message was not found.", 404);
  await channelFor(db, userId, row.channel_id);
  await db.query(
    `INSERT INTO community_reports (reporter_id, message_id, reported_user_id, reason, detail) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (reporter_id, message_id) DO NOTHING`,
    [userId, input.messageId, row.author_id, input.reason, typeof input.detail === "string" ? input.detail.slice(0, 500) : null],
  );
}

/** Reports a trader (their behaviour, profile or direct messages) rather than one message. */
export async function reportUser(userId: string, input: { username: string; reason: unknown; detail?: unknown }, db: Db = getPool()) {
  if (!REASONS.includes(input.reason as (typeof REASONS)[number])) throw new CommunityError("Choose a reason.", 400);
  await requireUsername(db, userId);
  const other = await findUser(input.username, db);
  if (!other || other.id === userId) throw new CommunityError("No trader with that username.", 404);
  await db.query(
    `INSERT INTO community_reports (reporter_id, message_id, reported_user_id, reason, detail) VALUES ($1, NULL, $2, $3, $4)
     ON CONFLICT (reporter_id, reported_user_id) WHERE message_id IS NULL AND status = 'open' DO NOTHING`,
    [userId, other.id, input.reason, typeof input.detail === "string" ? input.detail.slice(0, 500) : null],
  );
}

export async function listReports(db: Db = getPool()) {
  const result = await db.query<{ id: string; reason: string; detail: string | null; created_at: Date; message_id: string | null; body: string | null; deleted_at: Date | null; reported: string | null; reporter: string | null; channel_id: string | null }>(
    `SELECT r.id, r.reason, r.detail, r.created_at, r.message_id, m.body, m.deleted_at, m.channel_id,
            target.username AS reported, reporter.username AS reporter
       FROM community_reports AS r
       LEFT JOIN messages AS m ON m.id = r.message_id
       LEFT JOIN auth_users AS target ON target.id = r.reported_user_id
       LEFT JOIN auth_users AS reporter ON reporter.id = r.reporter_id
      WHERE r.status = 'open' ORDER BY r.created_at LIMIT 100`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    reason: row.reason,
    detail: row.detail,
    createdAt: row.created_at.toISOString(),
    messageId: row.message_id,
    channelId: row.channel_id,
    body: row.deleted_at ? "(deleted)" : row.body,
    reported: row.reported,
    reporter: row.reporter,
  }));
}

/** Moderator decisions on a report: dismiss, delete the message, or suspend its author. */
export async function moderate(
  moderatorId: string,
  input: { reportId: string; action: "dismiss" | "delete" | "timeout" | "ban"; hours?: number; reason?: string },
  db: Db = getPool(),
) {
  const me = await getMe(moderatorId, db);
  if (!me.isModerator) throw new CommunityError("Only moderators can do that.", 403);
  const found = await db.query<{ message_id: string | null; reported_user_id: string | null }>("SELECT message_id, reported_user_id FROM community_reports WHERE id = $1 AND status = 'open'", [input.reportId]);
  const reportRow = found.rows[0];
  if (!reportRow) throw new CommunityError("That report is already handled.", 409);

  if ((input.action === "delete" || input.action === "timeout" || input.action === "ban") && reportRow.message_id) {
    await db.query("UPDATE messages SET deleted_at = COALESCE(deleted_at, now()), deleted_by = $2 WHERE id = $1", [reportRow.message_id, moderatorId]);
    await db.query("INSERT INTO moderation_actions (moderator_id, target_user_id, message_id, action, reason) VALUES ($1, $2, $3, 'delete_message', $4)", [moderatorId, reportRow.reported_user_id, reportRow.message_id, input.reason ?? null]);
  }
  if ((input.action === "timeout" || input.action === "ban") && reportRow.reported_user_id) {
    const hours = input.action === "ban" ? 24 * 365 * 10 : Math.min(Math.max(Math.round(input.hours ?? 24), 1), 24 * 30);
    await db.query("UPDATE auth_users SET community_banned_until = now() + ($2 * interval '1 hour') WHERE id = $1", [reportRow.reported_user_id, hours]);
    await db.query(
      "INSERT INTO moderation_actions (moderator_id, target_user_id, action, until, reason) VALUES ($1, $2, $3, now() + ($4 * interval '1 hour'), $5)",
      [moderatorId, reportRow.reported_user_id, input.action === "ban" ? "ban" : "timeout", hours, input.reason ?? null],
    );
  }
  await db.query(
    // This report, and any other open report about the same message.
    "UPDATE community_reports SET status = $2, resolved_by = $3, resolved_at = now() WHERE status = 'open' AND (id = $1 OR ($4::uuid IS NOT NULL AND message_id = $4::uuid))",
    [input.reportId, input.action === "dismiss" ? "dismissed" : "resolved", moderatorId, reportRow.message_id],
  );
}

/** Copies a strategy someone shared into the user's own saved strategies. */
export async function copySharedStrategy(userId: string, messageId: string, savedLimit: number | null, db: Db = getPool(), planId = "free") {
  const result = await db.query<{ channel_id: string; attachment: { type?: string; definition?: unknown; name?: string } | null; author: string }>(
    "SELECT m.channel_id, m.attachment, u.username AS author FROM messages AS m JOIN auth_users AS u ON u.id = m.author_id WHERE m.id = $1 AND m.deleted_at IS NULL",
    [messageId],
  );
  const row = result.rows[0];
  if (!row || row.attachment?.type !== "strategy") throw new CommunityError("That shared strategy was not found.", 404);
  await channelFor(db, userId, row.channel_id);
  const checked = validateStrategy(row.attachment.definition);
  if (!checked.valid) throw new CommunityError("That strategy can no longer be read.", 409);
  const pro = planId === "pro" ? null : proPresetFor(checked.definition);
  if (pro) throw new CommunityError(`"${pro.name}" is part of the Pro plan. Upgrade to Pro to copy it.`, 403, "PRO_PRESET");
  const definition = {
    ...checked.definition,
    meta: { ...checked.definition.meta, description: `Copied from @${row.author}. ${checked.definition.meta.description ?? ""}`.trim().slice(0, 300) },
  };
  return createStrategy(userId, definition, savedLimit, db);
}

/** How many messages a channel may have pinned at once. */
export const MAX_PINS = 3;

/** Moderators: pin or unpin a message in a public channel. */
export async function setPinned(userId: string, messageId: string, pinned: boolean, db: Db = getPool()) {
  const me = await getMe(userId, db);
  if (!me.isModerator) throw new CommunityError("Only moderators can pin messages.", 403);
  const found = await db.query<{ channel_id: string; kind: string; pinned_at: Date | null; author_id: string }>(
    "SELECT m.channel_id, c.kind, m.pinned_at, m.author_id FROM messages AS m JOIN channels AS c ON c.id = m.channel_id WHERE m.id = $1 AND m.deleted_at IS NULL",
    [messageId],
  );
  const message = found.rows[0];
  if (!message) throw new CommunityError("That message was not found.", 404);
  if (message.kind !== "public") throw new CommunityError("Only messages in public channels can be pinned.", 409);
  if (pinned === (message.pinned_at !== null)) return;
  if (pinned) {
    const count = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM messages WHERE channel_id = $1 AND pinned_at IS NOT NULL AND deleted_at IS NULL", [message.channel_id]);
    if ((count.rows[0]?.n ?? 0) >= MAX_PINS) throw new CommunityError(`A channel can have ${MAX_PINS} pinned messages. Unpin one first.`, 409);
  }
  await db.query(pinned ? "UPDATE messages SET pinned_at = now(), pinned_by = $2 WHERE id = $1" : "UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE id = $1 AND $2::uuid IS NOT NULL", [messageId, userId]);
  await db.query("INSERT INTO moderation_actions (moderator_id, target_user_id, message_id, action) VALUES ($1, $2, $3, $4)", [userId, message.author_id, messageId, pinned ? "pin" : "unpin"]);
}

/** A channel's pinned messages, newest pin first. Empty before migration 031. */
export async function listPinned(userId: string, channelId: string, db: Db = getPool(), viewerPro = false): Promise<MessageView[]> {
  // The same access rule as reading the channel (a direct message is for its two members).
  await channelFor(db, userId, channelId);
  const result = await db
    .query<{ id: string; channel_id: string; author_id: string; username: string; display_name: string | null; body: string; reply_to: string | null; attachment: unknown; edited_at: Date | null; created_at: Date }>(
      `SELECT m.id, m.channel_id, m.author_id, u.username, u.display_name, m.body, m.reply_to, m.attachment, m.edited_at, m.created_at
         FROM messages AS m JOIN auth_users AS u ON u.id = m.author_id
        WHERE m.channel_id = $1 AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL
        ORDER BY m.pinned_at DESC LIMIT $2`,
      [channelId, MAX_PINS],
    )
    .catch((error: { code?: string }) => {
      if (error.code === "42703") return { rows: [] };
      throw error;
    });
  return result.rows.map((row) => ({
    id: row.id,
    channelId: row.channel_id,
    author: { username: row.username, displayName: row.display_name },
    body: row.body,
    replyTo: row.reply_to,
    attachment: attachmentFor(row.attachment, viewerPro),
    editedAt: row.edited_at?.toISOString() ?? null,
    deleted: false,
    createdAt: row.created_at.toISOString(),
    mine: row.author_id === userId,
  }));
}
