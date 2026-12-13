import { csvCell } from "@trademind/shared/csv";
import type { AuthUser } from "@trademind/api/lib/auth";
import { deleteAccount, issueToken } from "@trademind/api/lib/account-store";
import { accountInviteEmail, buildLink, passwordResetEmail, sendEmail, verificationEmail } from "@trademind/api/lib/email";
import { getPool } from "@trademind/api/lib/market-data-store";
import { getOverview } from "@trademind/api/lib/admin/overview";
import { getMoney, listPayments } from "@trademind/api/lib/admin/money";
import { getSystemHealth } from "@trademind/api/lib/admin/system";
import { activationFunnel } from "@trademind/api/lib/onboarding";
import { getPlanSettings, PlanSettingsError, savePlanSettings } from "@trademind/api/lib/plan-settings";
import { listFeedback, setFeedbackStatus } from "@trademind/api/lib/feedback";
import { exportAccountData } from "@trademind/api/lib/account-export";
import { getTradingHealth, listAllDeployments, pauseDeploymentAsStaff } from "@trademind/api/lib/admin/trading";
import { setBrokerTradingPause } from "@trademind/api/lib/admin/platform";
import { changeChannel, getCommunityAdmin, liftRestriction, restrictUser } from "@trademind/api/lib/admin/community";
import { createAnnouncement, endAnnouncement, listAnnouncements } from "@trademind/api/lib/admin/announcements";
import { getStrategyDetail, listAllStrategies, unverifiedLatestRuns } from "@trademind/api/lib/admin/strategies";
import { verifyRun } from "./verified-test";
import { listStaff, removeStaffAccess, setStaffAccess, getStaffPresets, saveStaffPresets } from "@trademind/api/lib/admin/staff";
import {
  addNote,
  AdminError,
  changePlan,
  createAccountForSomeone,
  getUserDetail,
  listUsers,
  parseUntil,
  planLine,
  setDisabled,
  setUsernameFor,
  changeEmailFor,
  signOutEverywhere,
} from "@trademind/api/lib/admin/users";
import { checkUsername, CommunityError } from "@trademind/api/lib/community/store";
import { createStrategy, TesterError } from "@trademind/api/lib/tester-store";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { can, normalizeGrant } from "@trademind/shared/permissions";
import { hasFreshStepUp, type AdminFlowResult } from "./admin-route";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asObject = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
const page = (value: string | null) => Math.max(1, Number(value) || 1);
const forbidden = (what: string): AdminFlowResult => ({ status: 403, body: { error: `You do not have access to ${what}. Ask the owner to give it to you.`, code: "NO_PERMISSION" } });

/** Turns refusals from the admin stores into responses; anything else is a real error. */
async function guard(work: () => Promise<AdminFlowResult>): Promise<AdminFlowResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AdminError || error instanceof TesterError || error instanceof CommunityError) {
      const known = error as AdminError | TesterError | CommunityError;
      return { status: known.status, body: { error: known.message } };
    }
    throw error;
  }
}

/** Sends an email without letting a mail problem undo the change that was made. */
async function sendQuietly(message: Parameters<typeof sendEmail>[0]) {
  try {
    const result = await sendEmail(message);
    return result.delivered;
  } catch (error) {
    console.error("Admin email could not be sent.", error);
    return false;
  }
}

// ---------------------------------------------------------------- overview

export const overviewFlow = async (): Promise<AdminFlowResult> => {
  const [overview, activation] = await Promise.all([getOverview(), activationFunnel(30)]);
  return { status: 200, body: { ...overview, activation } };
};

// ---------------------------------------------------------------- users

export const usersFlow = async (query: URLSearchParams): Promise<AdminFlowResult> => ({
  status: 200,
  body: await listUsers({
    q: query.get("q"),
    sort: query.get("sort"),
    dir: query.get("dir"),
    plan: query.get("plan"),
    status: query.get("status"),
    role: query.get("role"),
    page: page(query.get("page")),
  }),
});

export async function userDetailFlow(id: string): Promise<AdminFlowResult> {
  if (!UUID.test(id)) return { status: 404, body: { error: "That account was not found." } };
  const detail = await getUserDetail(id);
  return detail ? { status: 200, body: detail } : { status: 404, body: { error: "That account was not found." } };
}

/** Whether a username is free, for the live check in Create account and the user page. */
export async function adminUsernameCheckFlow(query: URLSearchParams): Promise<AdminFlowResult> {
  const forUser = query.get("for");
  return { status: 200, body: await checkUsername(forUser && UUID.test(forUser) ? forUser : "00000000-0000-0000-0000-000000000000", query.get("name") ?? "") };
}

const PLAN_KINDS = ["free", "pro", "comp", "trial"] as const;

/**
 * One change to an account: { action, ... }. Each action needs its own
 * permission on top of seeing the Users tab.
 */
export function userActionFlow(admin: AuthUser, id: string, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That account was not found." } };
    const input = asObject(body);
    const audit = (action: string, detail?: unknown) => ({ action: `user.${action}`, target: id, detail });
    switch (input.action) {
      case "plan": {
        if (!can(admin, "users.plans")) return forbidden("plans and trials");
        const kind = PLAN_KINDS.find((item) => item === input.kind);
        if (!kind) return { status: 400, body: { error: "Choose Free, Pro, free Pro until a date, or a trial." } };
        let change: Parameters<typeof changePlan>[1];
        if (kind === "comp" || kind === "trial") {
          const until = kind === "trial" && input.until === null ? null : parseUntil(input.until);
          if (kind === "comp" && !until) return { status: 400, body: { error: "Choose a future end date, or no end date." } };
          if (kind === "trial" && input.until !== null && !until) return { status: 400, body: { error: "Choose a future end date for the trial, or end it." } };
          change = kind === "comp" ? { kind, until: until! } : { kind, until };
        } else change = { kind };
        const result = await changePlan(id, change);
        return { status: 200, body: { success: true }, audit: audit(`plan.${kind}`, result) };
      }
      case "username": {
        if (!can(admin, "users.support")) return forbidden("support actions");
        const result = await setUsernameFor(id, input.username);
        return { status: 200, body: { success: true, username: result.after.username }, audit: audit("username", result) };
      }
      case "email": {
        // Changing the address and then sending a reset would hand over the account,
        // so this also needs a fresh authenticator code.
        if (!can(admin, "users.support")) return forbidden("support actions");
        if (!hasFreshStepUp(admin)) return { status: 403, body: { error: "Confirm your authenticator code to do this.", code: "STEP_UP_REQUIRED" } };
        const result = await changeEmailFor(id, input.email, admin);
        return { status: 200, body: { success: true, email: result.after.email }, audit: audit("email", result) };
      }
      case "reset_password":
      case "resend_confirmation": {
        if (!can(admin, "users.support")) return forbidden("support actions");
        const row = await getPool().query<{ email: string; email_verified_at: Date | null }>("SELECT email, email_verified_at FROM auth_users WHERE id = $1", [id]);
        const person = row.rows[0];
        if (!person) return { status: 404, body: { error: "That account was not found." } };
        if (input.action === "resend_confirmation") {
          if (person.email_verified_at) return { status: 409, body: { error: "This email is already confirmed." } };
          const token = await issueToken(id, "verify_email");
          const sent = await sendQuietly(verificationEmail(person.email, buildLink("/verify-email", token)));
          return { status: 200, body: { success: true, emailSent: sent }, audit: audit("resend_confirmation") };
        }
        const token = await issueToken(id, "reset_password");
        const sent = await sendQuietly(passwordResetEmail(person.email, buildLink("/reset-password", token)));
        return { status: 200, body: { success: true, emailSent: sent }, audit: audit("reset_password") };
      }
      case "sign_out": {
        if (!can(admin, "users.support")) return forbidden("support actions");
        const result = await signOutEverywhere(id);
        return { status: 200, body: { success: true, ...result }, audit: audit("sign_out", result) };
      }
      case "disable":
      case "enable": {
        if (!can(admin, "users.disable")) return forbidden("disabling accounts");
        const result = await setDisabled(id, input.action === "disable", admin.id);
        return { status: 200, body: { success: true }, audit: audit(input.action, result) };
      }
      case "password_link": {
        // A link that sets the account's password, for the owner to send by hand when
        // email is not available. Whoever holds it can take the account, so: owner only
        // (users.delete is an owner-only permission), a fresh authenticator code, never
        // for a disabled or owner account, and the link itself is never logged.
        if (!can(admin, "users.delete")) return forbidden("password links (owner only)");
        if (!hasFreshStepUp(admin)) return { status: 403, body: { error: "Confirm your authenticator code to do this.", code: "STEP_UP_REQUIRED" } };
        const row = (await getPool().query<{ role: string; is_active: boolean }>("SELECT role, is_active FROM auth_users WHERE id = $1", [id])).rows[0];
        if (!row) return { status: 404, body: { error: "That account was not found." } };
        if (row.role === "superadmin") return { status: 409, body: { error: "Owner accounts set their password with Forgot password." } };
        if (!row.is_active) return { status: 409, body: { error: "Enable the account first: a disabled account cannot set a password." } };
        const token = await issueToken(id, "set_password");
        return { status: 200, body: { link: `${buildLink("/reset-password", token)}&welcome=1`, expiresIn: "7 days" }, audit: audit("password_link") };
      }
      case "community_restrict": {
        if (!can(admin, "community.moderate")) return forbidden("community moderation");
        const result = await restrictUser(admin.id, id, { action: input.restriction, hours: input.hours, reason: input.reason });
        return { status: 200, body: { success: true }, audit: audit(`community.${result.action}`, result) };
      }
      case "community_lift": {
        if (!can(admin, "community.moderate")) return forbidden("community moderation");
        await liftRestriction(admin.id, id);
        return { status: 200, body: { success: true }, audit: audit("community.lift") };
      }
      case "note": {
        if (!can(admin, "users.support")) return forbidden("support actions");
        await addNote(id, admin, input.body);
        return { status: 201, body: { success: true }, audit: audit("note") };
      }
      default:
        return { status: 400, body: { error: "Unknown action." } };
    }
  });
}

/**
 * { email, username, displayName?, country?, plan: { kind: "free"|"pro"|"comp", until? }, staffPermissions? }
 * Opens an account and emails a "choose your password" link.
 */
export function createAccountFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    const input = asObject(body);
    const planInput = asObject(input.plan);
    const kind = planInput.kind === "pro" || planInput.kind === "comp" ? planInput.kind : "free";
    if (kind !== "free" && !can(admin, "users.plans")) return forbidden("plans and trials");
    let plan: { kind: "free" } | { kind: "pro" } | { kind: "comp"; until: string } = { kind: "free" };
    if (kind === "pro") plan = { kind: "pro" };
    if (kind === "comp") {
      const until = parseUntil(planInput.until);
      if (!until) return { status: 400, body: { error: "Choose a future end date for free Pro, or no end date." } };
      plan = { kind: "comp", until };
    }
    let staffPermissions: string[] | null = null;
    if (input.staffPermissions !== undefined && input.staffPermissions !== null) {
      if (!can(admin, "staff.manage")) return forbidden("staff access");
      const grant = normalizeGrant(input.staffPermissions);
      if (!grant.ok) return { status: 400, body: { error: grant.error } };
      staffPermissions = grant.permissions.length ? grant.permissions : null;
      // Granting staff access needs a fresh authenticator code, as it does on the Staff page.
      if (staffPermissions && !hasFreshStepUp(admin)) {
        return { status: 403, body: { error: "Confirm your authenticator code to do this.", code: "STEP_UP_REQUIRED" } };
      }
    }
    const created = await createAccountForSomeone(
      { email: input.email, username: input.username, displayName: input.displayName, country: input.country, plan, staffPermissions },
      admin.id,
    );
    const token = await issueToken(created.id, "set_password");
    const emailSent = await sendQuietly(
      accountInviteEmail(created.email, `${buildLink("/reset-password", token)}&welcome=1`, { username: created.username, planLine: planLine(plan) }),
    );
    return {
      status: 201,
      body: { id: created.id, emailSent },
      audit: { action: "user.create", target: created.id, detail: { email: created.email, username: created.username, plan, staff: staffPermissions } },
    };
  });
}

// ---------------------------------------------------------------- strategies

export const strategiesFlow = async (query: URLSearchParams): Promise<AdminFlowResult> => ({
  status: 200,
  body: await listAllStrategies({
    q: query.get("q"),
    owner: query.get("owner"),
    timeframe: query.get("timeframe"),
    gate: query.get("gate"),
    minTrades: query.get("minTrades") ? Number(query.get("minTrades")) : null,
    running: query.get("running"),
    sort: query.get("sort"),
    dir: query.get("dir"),
    page: page(query.get("page")),
  }),
});

/** A strategy in full. Viewing its rules is recorded (once per admin, strategy and day). */
export async function strategyDetailFlow(admin: AuthUser, id: string): Promise<AdminFlowResult> {
  if (!UUID.test(id)) return { status: 404, body: { error: "That strategy was not found." } };
  const detail = await getStrategyDetail(id);
  if (!detail) return { status: 404, body: { error: "That strategy was not found." } };
  const seenToday = await getPool().query(
    `SELECT 1 FROM admin_audit_log WHERE admin_id = $1 AND action = 'strategy.view' AND target = $2 AND created_at >= date_trunc('day', now()) LIMIT 1`,
    [admin.id, id],
  );
  return {
    status: 200,
    body: detail,
    audit: (seenToday.rowCount ?? 0) > 0 ? undefined : { action: "strategy.view", target: id, detail: { owner: detail.strategy.ownerEmail, name: detail.strategy.name } },
  };
}

/**
 * Runs a strategy's latest test again on the server so the console shows
 * verified numbers (once per test; later views reuse the result). Recorded.
 */
export function verifyStrategyFlow(id: string, deps = { detail: getStrategyDetail, verify: verifyRun }): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That strategy was not found." } };
    const detail = await deps.detail(id);
    if (!detail) return { status: 404, body: { error: "That strategy was not found." } };
    const runId = detail.strategy.test?.runId;
    if (!runId) return { status: 409, body: { error: "This strategy has no finished test to verify." } };
    const result = await deps.verify(runId);
    if (!result.test) {
      return { status: 503, body: { error: "The test could not be run again within 40 seconds. Try again, or verify it later." } };
    }
    return { status: 200, body: { test: result.test }, audit: { action: "strategy.verify", target: id, detail: { runId } } };
  });
}

/** Time the batch may spend: under the route's 60-second limit, leaving room for one more test. */
const BATCH_BUDGET_MS = 15_000;

/** Verifies the newest unverified latest tests for as long as the time budget allows. Recorded. */
export function verifyStrategiesBatchFlow(deps = { pending: unverifiedLatestRuns, verify: verifyRun, now: () => Date.now() }): Promise<AdminFlowResult> {
  return guard(async () => {
    const started = deps.now();
    const { runs, remaining } = await deps.pending(25);
    let verified = 0;
    let failed = 0;
    for (const run of runs) {
      if (deps.now() - started > BATCH_BUDGET_MS) break;
      const result = await deps.verify(run.run_id);
      if (result.test) verified += 1;
      else failed += 1;
    }
    const left = Math.max(0, remaining - verified);
    return {
      status: 200,
      body: { verified, failed, remaining: left },
      audit: verified + failed > 0 ? { action: "strategy.verify_batch", target: null, detail: { verified, failed } } : undefined,
    };
  });
}

/** Copies a user's strategy into the admin's own list (their own records are untouched). */
export function copyStrategyFlow(admin: AuthUser, id: string): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That strategy was not found." } };
    const detail = await getStrategyDetail(id);
    if (!detail) return { status: 404, body: { error: "That strategy was not found." } };
    const definition = { ...(detail.definition as Record<string, unknown>) };
    const meta = { ...((definition.meta as Record<string, unknown>) ?? {}) };
    meta.name = `${String(meta.name ?? detail.strategy.name).slice(0, 60)} (copy of @${detail.strategy.ownerUsername ?? "user"})`.slice(0, 80);
    definition.meta = meta;
    const created = await createStrategy(admin.id, definition, getEntitlements(admin).limits.savedStrategies);
    return { status: 201, body: { strategy: created }, audit: { action: "strategy.copy", target: id, detail: { copyId: created.id } } };
  });
}

// ---------------------------------------------------------------- staff

export const staffFlow = async (): Promise<AdminFlowResult> => {
  const [staff, presets] = await Promise.all([listStaff(), getStaffPresets()]);
  return { status: 200, body: { staff, presets: presets.presets, customPresets: presets.custom } };
};

/** { action: "set", id|email, permissions } | { action: "remove", id|email } */
export function staffActionFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    const input = asObject(body);
    const who = { id: input.id, email: input.email };
    if (input.action === "set") {
      const result = await setStaffAccess(who, input.permissions, admin.id);
      return { status: 200, body: { success: true }, audit: { action: "staff.set", target: result.id, detail: { email: result.email, before: result.before, after: result.after } } };
    }
    if (input.action === "presets") {
      const result = await saveStaffPresets(input.presets === null ? null : input.presets, admin.id);
      return { status: 200, body: { presets: result.after }, audit: { action: "staff.presets", target: null, detail: result } };
    }
    if (input.action === "remove") {
      const result = await removeStaffAccess(who);
      return { status: 200, body: { success: true }, audit: { action: "staff.remove", target: result.id, detail: { email: result.email, before: result.before } } };
    }
    return { status: 400, body: { error: "Unknown action." } };
  });
}

// ---------------------------------------------------------------- money

export const moneyFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: await getMoney() });

export const paymentsFlow = async (query: URLSearchParams): Promise<AdminFlowResult> => ({
  status: 200,
  body: await listPayments({ currency: query.get("currency"), status: query.get("status"), provider: query.get("provider"), page: page(query.get("page")) }),
});

/** The whole payments ledger as CSV (amounts in major units), for the accountant. Recorded. */
export async function paymentsExportFlow(query: URLSearchParams): Promise<AdminFlowResult> {
  const { payments } = await listPayments({ currency: query.get("currency"), status: query.get("status"), provider: query.get("provider"), all: true });
  const escape = csvCell;
  const header = ["date", "provider", "reference", "status", "currency", "amount", "email", "username", "subscription"];
  const lines = payments.map((row) =>
    [row.occurredAt, row.provider, row.reference, row.status, row.currency, (row.amount / 100).toFixed(2), row.email, row.username, row.subscription].map(escape).join(","),
  );
  return {
    status: 200,
    body: { csv: [header.join(","), ...lines].join("\n"), rows: payments.length },
    audit: { action: "money.export", target: null, detail: { rows: payments.length, currency: query.get("currency"), status: query.get("status") } },
  };
}

// ---------------------------------------------------------------- trading

export const tradingHealthFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: await getTradingHealth() });

export const deploymentsFlow = async (query: URLSearchParams): Promise<AdminFlowResult> => ({
  status: 200,
  body: await listAllDeployments({ q: query.get("q"), status: query.get("status"), mode: query.get("mode"), sort: query.get("sort"), dir: query.get("dir"), page: page(query.get("page")) }),
});

/** { reason }: pauses a user's running strategy; the owner is told why. */
export function pauseDeploymentFlow(id: string, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That running strategy was not found." } };
    const result = await pauseDeploymentAsStaff(id, asObject(body).reason);
    return { status: 200, body: { success: true }, audit: { action: "trading.pause_deployment", target: result.owner, detail: { deployment: id, name: result.name, reason: result.reason } } };
  });
}

/** { paused, reason }: pauses or resumes all broker trading on the platform. Owner only. */
export function brokerPauseFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    const input = asObject(body);
    if (typeof input.paused !== "boolean") return { status: 400, body: { error: "Say whether to pause or resume." } };
    const reason = typeof input.reason === "string" ? input.reason.trim() : null;
    if (input.paused && !reason) return { status: 400, body: { error: "Say why: users see the reason on skipped orders." } };
    const state = await setBrokerTradingPause(input.paused, reason, admin.id);
    return { status: 200, body: state, audit: { action: input.paused ? "trading.global_pause" : "trading.global_resume", target: null, detail: { reason } } };
  });
}

// ---------------------------------------------------------------- community

export const communityAdminFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: await getCommunityAdmin() });

/** { action: "lift", userId } (moderate) | { action: "create"|"update"|"archive"|"restore", ... } (channels) */
export function communityActionFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    const input = asObject(body);
    if (input.action === "lift") {
      if (!can(admin, "community.moderate")) return forbidden("moderation");
      if (typeof input.userId !== "string" || !UUID.test(input.userId)) return { status: 400, body: { error: "Choose a trader." } };
      await liftRestriction(admin.id, input.userId);
      return { status: 200, body: { success: true }, audit: { action: "community.lift", target: input.userId } };
    }
    if (["create", "update", "archive", "restore"].includes(String(input.action))) {
      if (!can(admin, "community.channels")) return forbidden("channel management");
      const result = await changeChannel(input as Parameters<typeof changeChannel>[0]);
      return { status: 200, body: { success: true, id: result.id }, audit: { action: `community.channel_${String(input.action)}`, target: result.id, detail: { slug: result.slug, before: "before" in result ? result.before : null } } };
    }
    return { status: 400, body: { error: "Unknown action." } };
  });
}

// ---------------------------------------------------------------- announcements

export const announcementsFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: { announcements: await listAnnouncements() } });

/** { body, tone, audience, link, startsAt, endsAt } | { action: "end", id } */
export function announcementActionFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    const input = asObject(body);
    if (input.action === "end") {
      if (typeof input.id !== "string" || !UUID.test(input.id)) return { status: 400, body: { error: "Choose an announcement." } };
      await endAnnouncement(input.id);
      return { status: 200, body: { success: true }, audit: { action: "announcement.end", target: input.id } };
    }
    const created = await createAnnouncement(input, admin.id);
    return { status: 201, body: created, audit: { action: "announcement.create", target: created.id, detail: { body: input.body, audience: input.audience, endsAt: input.endsAt } } };
  });
}

/**
 * { rows: [{ email, username, displayName?, country?, plan?: "free"|"pro"|"comp", until? }] }, at most 200.
 * Each row is checked and created on its own; one bad row never stops the rest.
 */
export async function bulkCreateFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  const rows = asObject(body).rows;
  if (!Array.isArray(rows) || rows.length === 0) return { status: 400, body: { error: "Add at least one row." } };
  if (rows.length > 200) return { status: 400, body: { error: "At most 200 accounts at a time." } };
  const results: Array<{ row: number; email: string; ok: boolean; message: string; id?: string }> = [];
  for (const [index, raw] of rows.entries()) {
    const row = asObject(raw);
    const email = String(row.email ?? "");
    const result = await createAccountFlow(admin, {
      email: row.email,
      username: row.username,
      displayName: row.displayName,
      country: row.country,
      plan: row.plan === "pro" ? { kind: "pro" } : row.plan === "comp" ? { kind: "comp", until: row.until || "none" } : { kind: "free" },
    });
    const created = result.status === 201;
    results.push({
      row: index + 1,
      email,
      ok: created,
      id: created ? (result.body as { id: string }).id : undefined,
      message: created ? ((result.body as { emailSent: boolean }).emailSent ? "Created; invitation sent." : "Created; the invitation email could not be sent.") : String((result.body as { error?: string }).error ?? "Not created."),
    });
  }
  const createdCount = results.filter((item) => item.ok).length;
  return {
    status: 200,
    body: { created: createdCount, failed: results.length - createdCount, results },
    audit: { action: "user.bulk_create", target: null, detail: { created: createdCount, failed: results.length - createdCount, emails: results.filter((item) => item.ok).map((item) => item.email) } },
  };
}

// ---------------------------------------------------------------- system

export const systemFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: await getSystemHealth() });

// ---------------------------------------------------------------- deleting accounts (owner only)

/** Everything held about one account, for the owner to keep before deleting it. */
export function userExportFlow(id: string): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That account was not found." } };
    const data = await exportAccountData(id);
    if (!data) return { status: 404, body: { error: "That account was not found." } };
    return { status: 200, body: data, audit: { action: "user.export", target: id } };
  });
}

/** { confirmEmail }: permanently deletes an account. Never the owner's own or another owner. */
export function deleteUserFlow(admin: AuthUser, id: string, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!UUID.test(id)) return { status: 404, body: { error: "That account was not found." } };
    if (id === admin.id) return { status: 409, body: { error: "You cannot delete your own account from here." } };
    const target = (await getPool().query<{ email: string; role: string }>("SELECT email, role FROM auth_users WHERE id = $1", [id])).rows[0];
    if (!target) return { status: 404, body: { error: "That account was not found." } };
    if (target.role === "superadmin") return { status: 409, body: { error: "An owner account cannot be deleted here." } };
    const typed = String(asObject(body).confirmEmail ?? "").trim().toLowerCase();
    if (typed !== target.email.toLowerCase()) return { status: 400, body: { error: "Type the account's email address exactly to confirm." } };
    const deleted = await deleteAccount(id);
    if (!deleted) return { status: 404, body: { error: "That account was not found." } };
    return { status: 200, body: { success: true }, audit: { action: "user.delete", target: id, detail: { email: target.email, role: target.role } } };
  });
}

// ---------------------------------------------------------------- help & feedback inbox

export const feedbackFlow = async (query: URLSearchParams): Promise<AdminFlowResult> => {
  const status = query.get("status");
  return { status: 200, body: await listFeedback(status === "done" || status === "all" ? status : "open") };
};

/** { id, done } */
export function feedbackActionFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    if (!can(admin, "users.support")) return forbidden("support actions");
    const input = asObject(body);
    if (typeof input.id !== "string" || !UUID.test(input.id)) return { status: 400, body: { error: "Choose a message." } };
    const changed = await setFeedbackStatus(input.id, input.done === true, admin.id);
    if (!changed) return { status: 404, body: { error: "That message was not found." } };
    return { status: 200, body: { success: true }, audit: { action: input.done === true ? "feedback.done" : "feedback.reopen", target: input.id } };
  });
}

// ---------------------------------------------------------------- settings (owner only)

export const planSettingsFlow = async (): Promise<AdminFlowResult> => ({ status: 200, body: await getPlanSettings() });

/** { free: { key: number|null }, pro: {...} }: replaces the owner's limit edits. */
export function savePlanSettingsFlow(admin: AuthUser, body: unknown): Promise<AdminFlowResult> {
  return guard(async () => {
    try {
      const change = await savePlanSettings(body, admin.id);
      return { status: 200, body: await getPlanSettings(), audit: { action: "settings.plan_limits", target: null, detail: change } };
    } catch (error) {
      if (error instanceof PlanSettingsError) return { status: 400, body: { error: error.message } };
      throw error;
    }
  });
}
