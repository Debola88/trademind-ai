// Staff access: who may open which admin tab, and do what inside it.
//
// There are three kinds of account: "user" (everyone), "staff" (given access
// tab by tab) and "superadmin" (the owner, who has everything). A staff
// member's access is the list of permissions the superadmin ticked for them;
// nothing else grants access. This file is the only place access is decided:
// never check a role by name anywhere else, call can().

/** Account kinds, as stored in auth_users.role. */
export const ACCOUNT_ROLES = Object.freeze(["user", "staff", "superadmin"]);

/**
 * The admin console's sidebar tabs, in order. Each has a `view` permission
 * (shows the tab) and the actions that can be granted inside it.
 * `superadminOnly` tabs and actions can never be granted to staff.
 */
export const ADMIN_TABS = Object.freeze([
  { id: "overview", label: "Overview", path: "/admin", view: "overview.view", actions: [] },
  {
    id: "users",
    label: "Users",
    path: "/admin/users",
    view: "users.view",
    actions: [
      { id: "users.support", label: "Support actions", help: "Send password resets and confirmations, sign people out, set usernames, write notes." },
      { id: "users.disable", label: "Disable accounts", help: "Stop an account signing in, and turn it back on." },
      { id: "users.create", label: "Create accounts", help: "Open accounts for people, with a username already set." },
      { id: "users.plans", label: "Plans and trials", help: "Give Pro (for good or until a date), extend or end trials." },
    ],
  },
  {
    id: "strategies",
    label: "Strategies",
    path: "/admin/strategies",
    view: "strategies.view",
    actions: [{ id: "strategies.copy", label: "Copy strategies", help: "Copy a user's strategy into their own list to test it." }],
  },
  {
    id: "trading",
    label: "Trading",
    path: "/admin/trading",
    view: "trading.view",
    actions: [{ id: "trading.pause", label: "Pause strategies", help: "Pause a user's running strategy." }],
  },
  {
    id: "money",
    label: "Money",
    path: "/admin/money",
    view: "money.view",
    actions: [{ id: "money.export", label: "Export payments", help: "Download the payments ledger." }],
  },
  {
    id: "community",
    label: "Community",
    path: "/admin/community",
    view: "community.view",
    actions: [
      { id: "community.moderate", label: "Moderate", help: "Handle reports, delete messages, mute and ban. Shows a moderator badge in the community." },
      { id: "community.channels", label: "Manage channels", help: "Create, rename, archive and order channels." },
    ],
  },
  {
    id: "comms",
    label: "Communications",
    path: "/admin/emails",
    view: "comms.view",
    actions: [{ id: "comms.send", label: "Send", help: "Send email broadcasts and announcements." }],
  },
  { id: "system", label: "System", path: "/admin/system", view: "system.view", actions: [] },
  { id: "audit", label: "Audit log", path: "/admin/audit", view: "audit.view", actions: [] },
  { id: "staff", label: "Staff", path: "/admin/staff", view: "staff.manage", actions: [], superadminOnly: true },
  { id: "settings", label: "Settings", path: "/admin/settings", view: "settings.edit", actions: [], superadminOnly: true },
]);

/** Powers that only the superadmin has, never grantable to staff. */
export const SUPERADMIN_ONLY = Object.freeze(["staff.manage", "settings.edit", "users.delete", "trading.global_pause"]);

/** Every permission that may be granted to staff. */
export const GRANTABLE_PERMISSIONS = Object.freeze(
  ADMIN_TABS.filter((tab) => !tab.superadminOnly).flatMap((tab) => [tab.view, ...tab.actions.map((action) => action.id)]),
);

const ALL_PERMISSIONS = new Set([...GRANTABLE_PERMISSIONS, ...SUPERADMIN_ONLY]);

/** The tab a permission belongs to, or null. */
export function tabOf(permission) {
  return ADMIN_TABS.find((tab) => tab.view === permission || tab.actions.some((action) => action.id === permission)) ?? null;
}

/** True for a known permission name. */
export const isPermission = (value) => ALL_PERMISSIONS.has(value);

/** Whether the account is staff or the superadmin (may enter the console at all). */
export function isStaff(user) {
  return user?.role === "staff" || user?.role === "superadmin";
}

/** The one access check. The superadmin can do everything; staff only what they were granted. */
export function can(user, permission) {
  if (!user || !isPermission(permission)) return false;
  if (user.role === "superadmin") return true;
  if (user.role !== "staff") return false;
  if (SUPERADMIN_ONLY.includes(permission)) return false;
  return Array.isArray(user.permissions) && user.permissions.includes(permission);
}

/** The sidebar tabs this person may open, in order. */
export function visibleTabs(user) {
  return ADMIN_TABS.filter((tab) => can(user, tab.view));
}

/**
 * Cleans a list of permissions to grant: unknown and superadmin-only ones are
 * refused, and any action brings in its tab's view (an action is useless
 * without seeing the tab). Returns { ok, permissions } or { ok: false, error }.
 */
export function normalizeGrant(requested) {
  if (!Array.isArray(requested)) return { ok: false, error: "Choose the tabs this person may use." };
  const result = new Set();
  for (const permission of requested) {
    if (typeof permission !== "string" || !isPermission(permission)) return { ok: false, error: `Unknown permission "${String(permission)}".` };
    if (SUPERADMIN_ONLY.includes(permission)) return { ok: false, error: `"${permission}" belongs to the owner and cannot be given to staff.` };
    result.add(permission);
    const tab = tabOf(permission);
    if (tab) result.add(tab.view);
  }
  return { ok: true, permissions: GRANTABLE_PERMISSIONS.filter((permission) => result.has(permission)) };
}

/** Ready-made sets of tabs; the superadmin can adjust every box afterwards. */
export const STAFF_PRESETS = Object.freeze([
  { id: "support", label: "Support", permissions: ["overview.view", "users.view", "users.support", "strategies.view"] },
  { id: "moderator", label: "Moderator", permissions: ["community.view", "community.moderate"] },
  { id: "analyst", label: "Analyst", permissions: ["overview.view", "money.view", "strategies.view"] },
  { id: "operations", label: "Operations", permissions: ["overview.view", "users.view", "users.support", "trading.view", "trading.pause", "system.view"] },
]);
