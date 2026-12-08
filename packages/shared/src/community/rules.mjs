// Community rules, as pure functions shared by the server and the browser.

export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
export const MAX_MESSAGE_LENGTH = 4_000;
/** Posts allowed per user per minute, across all channels. */
export const POSTS_PER_MINUTE = 8;
/** New accounts cannot post links for this long (a common spam pattern). */
export const NEW_ACCOUNT_LINK_HOURS = 24;
/** A username someone gave up is held for them this long before others can take it. */
export const USERNAME_HOLD_DAYS = 30;
/** How often an open app reports that its user is active. */
export const PRESENCE_HEARTBEAT_MS = 60_000;
/** Someone seen within this window counts as online (two missed heartbeats). */
export const ONLINE_WINDOW_MS = 2 * 60_000;

/** True when a last-seen time is recent enough to show the person as online. */
export function isOnline(lastSeenAt, nowMs = Date.now()) {
  if (!lastSeenAt) return false;
  const seenMs = Date.parse(lastSeenAt);
  return Number.isFinite(seenMs) && nowMs - seenMs <= ONLINE_WINDOW_MS;
}

// Names that would impersonate staff or the product, or confuse mentions.
const RESERVED = new Set([
  "admin", "administrator", "mod", "moderator", "moderators", "staff", "support", "help", "team", "official",
  "corratrade", "corra", "trademind", "system", "root", "everyone", "here", "channel", "all", "null", "undefined",
  "security", "billing", "api", "bot", "news", "announcements",
]);

/** A username's problem in plain words, or null when it is fine. Input is lower-cased first. */
export function usernameProblem(raw) {
  const username = String(raw ?? "").trim().toLowerCase();
  if (username.length < 3 || username.length > 20) return "Usernames are 3 to 20 characters.";
  if (!USERNAME_PATTERN.test(username)) return "Use only lowercase letters, numbers and underscores.";
  if (/^_|_$/.test(username) || username.includes("__")) return "Underscores cannot start, end or repeat.";
  if (/^\d+$/.test(username)) return "Include at least one letter.";
  const bare = username.replace(/_/g, "");
  if (RESERVED.has(username) || RESERVED.has(bare) || [...RESERVED].some((word) => word.length >= 5 && bare.startsWith(word))) {
    return "That username is reserved.";
  }
  return null;
}

export function normalizeUsername(raw) {
  return String(raw ?? "").trim().toLowerCase().replace(/^@/, "");
}

/** Usernames mentioned as @name, each once, in order. */
export function extractMentions(body) {
  const names = [];
  for (const match of String(body).matchAll(/(^|[^\w@])@([a-z0-9_]{3,20})\b/gi)) {
    const name = match[2].toLowerCase();
    if (!names.includes(name)) names.push(name);
  }
  return names.slice(0, 10);
}

export function containsLink(body) {
  return /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|io|co|app|xyz|me|info|biz|link|ly|gg|ru|cn)(\/\S*)?\b/i.test(String(body));
}

/** Cleans a message body: trims, collapses runs of blank lines, and checks length. */
export function prepareMessage(raw) {
  const body = String(raw ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length > MAX_MESSAGE_LENGTH) return { ok: false, error: `Messages are at most ${MAX_MESSAGE_LENGTH} characters.` };
  return { ok: true, body };
}

/** Splits a body into text and @mention parts for rendering (no HTML involved). */
export function messageParts(body) {
  const parts = [];
  let last = 0;
  for (const match of String(body).matchAll(/(^|[^\w@])@([a-z0-9_]{3,20})\b/gi)) {
    const start = match.index + match[1].length;
    if (start > last) parts.push({ type: "text", value: body.slice(last, start) });
    parts.push({ type: "mention", value: match[2].toLowerCase() });
    last = start + match[2].length + 1;
  }
  if (last < body.length) parts.push({ type: "text", value: body.slice(last) });
  return parts;
}
