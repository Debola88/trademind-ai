export type AccountRole = "user" | "staff" | "superadmin";

export type AdminTab = {
  id: string;
  label: string;
  path: string;
  view: string;
  actions: Array<{ id: string; label: string; help: string }>;
  superadminOnly?: boolean;
};

export type AccessSubject = { role: AccountRole | string; permissions?: string[] } | null | undefined;

export declare const ACCOUNT_ROLES: readonly AccountRole[];
export declare const ADMIN_TABS: readonly AdminTab[];
export declare const SUPERADMIN_ONLY: readonly string[];
export declare const GRANTABLE_PERMISSIONS: readonly string[];
export declare const STAFF_PRESETS: ReadonlyArray<{ id: string; label: string; permissions: string[] }>;

export declare function tabOf(permission: string): AdminTab | null;
export declare function isPermission(value: unknown): boolean;
export declare function isStaff(user: AccessSubject): boolean;
export declare function can(user: AccessSubject, permission: string): boolean;
export declare function visibleTabs(user: AccessSubject): AdminTab[];
export declare function normalizeGrant(requested: unknown): { ok: true; permissions: string[] } | { ok: false; error: string };
