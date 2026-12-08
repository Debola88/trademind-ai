import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_TABS,
  GRANTABLE_PERMISSIONS,
  SUPERADMIN_ONLY,
  STAFF_PRESETS,
  can,
  isStaff,
  normalizeGrant,
  visibleTabs,
} from "../packages/shared/src/permissions.mjs";
import { NO_END_DATE, parseUntil, planLine } from "../apps/api/src/lib/admin/users.ts";
import { hasFreshStepUp } from "../apps/web/src/lib/server/admin-route.ts";
import { getEntitlements } from "../apps/api/src/lib/entitlements.ts";

const staff = (permissions) => ({ role: "staff", permissions });
const owner = { role: "superadmin", permissions: [] };
const user = { role: "user", permissions: [] };

// ---------------------------------------------------------------- permissions

test("every permission check goes through can(): staff get exactly what they were given", () => {
  for (const permission of GRANTABLE_PERMISSIONS) {
    assert.equal(can(staff([permission]), permission), true, permission);
    // Holding everything else does not grant it.
    assert.equal(can(staff(GRANTABLE_PERMISSIONS.filter((item) => item !== permission)), permission), false, `${permission} without it`);
  }
});

test("the owner can do everything; ordinary users can do nothing in the console", () => {
  for (const permission of [...GRANTABLE_PERMISSIONS, ...SUPERADMIN_ONLY]) {
    assert.equal(can(owner, permission), true, permission);
    assert.equal(can(user, permission), false, permission);
    assert.equal(can({ role: "user", permissions: [permission] }, permission), false, "a user with a stray permission row still gets nothing");
  }
  assert.equal(isStaff(owner), true);
  assert.equal(isStaff(staff([])), true);
  assert.equal(isStaff(user), false);
  assert.equal(isStaff(null), false);
  assert.equal(can(null, "users.view"), false);
});

test("owner-only powers can never be granted to staff, even if stored", () => {
  for (const permission of SUPERADMIN_ONLY) {
    assert.equal(can(staff([permission]), permission), false, permission);
    assert.equal(normalizeGrant([permission]).ok, false, permission);
  }
  assert.ok(SUPERADMIN_ONLY.includes("staff.manage"));
  assert.ok(!GRANTABLE_PERMISSIONS.includes("staff.manage"));
});

test("unknown permissions are refused and never allowed", () => {
  assert.equal(can(owner, "made.up"), false);
  assert.equal(normalizeGrant(["users.view", "made.up"]).ok, false);
  assert.equal(normalizeGrant("users.view").ok, false);
});

test("granting an action brings in its tab, so it can be used", () => {
  const grant = normalizeGrant(["users.plans", "money.export"]);
  assert.equal(grant.ok, true);
  assert.deepEqual([...grant.permissions].sort(), ["money.export", "money.view", "users.plans", "users.view"].sort());
});

test("the sidebar shows exactly the tabs given, in order", () => {
  assert.deepEqual(visibleTabs(staff(["community.view", "community.moderate"])).map((tab) => tab.id), ["community"]);
  assert.deepEqual(visibleTabs(staff(["money.view", "overview.view"])).map((tab) => tab.id), ["overview", "money"]);
  // An action without its tab's view shows nothing (normalizeGrant prevents storing it).
  assert.deepEqual(visibleTabs(staff(["users.plans"])).map((tab) => tab.id), []);
  assert.equal(visibleTabs(owner).length, ADMIN_TABS.length, "the owner sees every tab, Staff included");
  assert.ok(!visibleTabs(staff(GRANTABLE_PERMISSIONS)).some((tab) => tab.id === "staff"), "staff never see the Staff tab");
  assert.deepEqual(visibleTabs(user), []);
});

test("presets are valid grants", () => {
  for (const preset of STAFF_PRESETS) {
    const grant = normalizeGrant(preset.permissions);
    assert.equal(grant.ok, true, preset.id);
    assert.deepEqual([...grant.permissions].sort(), [...preset.permissions].sort(), `${preset.id} is already complete`);
  }
});

test("a moderator is simply staff with the community moderate permission", () => {
  assert.equal(can(staff(["community.view", "community.moderate"]), "community.moderate"), true);
  assert.equal(can(staff(["community.view"]), "community.moderate"), false);
});

// ---------------------------------------------------------------- limits

test("unlimited limits go to the owner and to staff who test users' strategies, not to every staff member", () => {
  const unlimited = getEntitlements({ plan: "free", role: "superadmin" }).limits;
  assert.equal(getEntitlements({ plan: "free", role: "staff", permissions: ["strategies.view", "strategies.copy"] }).limits, unlimited);
  assert.notEqual(getEntitlements({ plan: "free", role: "staff", permissions: ["community.view"] }).limits, unlimited);
  assert.notEqual(getEntitlements({ plan: "free", role: "user" }).limits, unlimited);
});

// ---------------------------------------------------------------- step-up

test("a confirmed authenticator code covers sensitive actions for 10 minutes", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(hasFreshStepUp({ stepUpAt: "2026-12-07T11:55:00Z" }, now), true);
  assert.equal(hasFreshStepUp({ stepUpAt: "2026-12-07T11:49:59Z" }, now), false);
  assert.equal(hasFreshStepUp({ stepUpAt: null }, now), false);
  assert.equal(hasFreshStepUp({ stepUpAt: "2026-12-07T12:05:00Z" }, now), false, "a time in the future is not trusted");
});

// ---------------------------------------------------------------- plans

test("free Pro end dates must be in the future and within five years; 'none' means no end date", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(parseUntil("2027-01-06T23:59:59Z", now), "2027-01-06T23:59:59.000Z");
  assert.equal(parseUntil("none", now), NO_END_DATE);
  assert.equal(parseUntil("2026-12-01T00:00:00Z", now), null);
  assert.equal(parseUntil("2040-01-01T00:00:00Z", now), null);
  assert.equal(parseUntil("soon", now), null);
  assert.equal(parseUntil(30, now), null);
});

test("plan wording for the invitation email", () => {
  assert.equal(planLine({ kind: "free" }), "You start on the Free plan.");
  assert.equal(planLine({ kind: "pro" }), "You have the Pro plan.");
  assert.equal(planLine({ kind: "comp", until: NO_END_DATE }), "You have Pro, free, with no end date.");
  assert.match(planLine({ kind: "comp", until: "2027-01-06T23:59:59.000Z" }), /free until 6 January 2027/);
});
