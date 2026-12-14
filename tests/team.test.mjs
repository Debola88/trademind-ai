import assert from "node:assert/strict";
import test from "node:test";
import { acceptRefusal, inviteRefusal, normalizeInviteEmail } from "@trademind/shared/team/team";
import { applyLimitOverrides, ADMIN_LIMITS, EDITABLE_LIMITS, PLAN_LIMITS, validateLimitOverrides } from "@trademind/shared/tester/entitlements";

const base = { email: "a@b.co", ownerEmail: "owner@x.co", seats: 2, taken: 0, ownerIsMember: false, alreadyInvited: false };

test("emails are cleaned and checked", () => {
  assert.equal(normalizeInviteEmail("  A@B.Co "), "a@b.co");
  assert.equal(normalizeInviteEmail("nope"), null);
  assert.equal(normalizeInviteEmail(42), null);
});

test("invite refusals: seats, own address, members cannot own, re-sending is free", () => {
  assert.equal(inviteRefusal(base), null);
  assert.match(inviteRefusal({ ...base, email: null }), /valid email/);
  assert.match(inviteRefusal({ ...base, seats: 0 }), /does not include/);
  assert.match(inviteRefusal({ ...base, taken: 2 }), /All 2 team seats/);
  assert.equal(inviteRefusal({ ...base, taken: 2, alreadyInvited: true }), null);
  assert.match(inviteRefusal({ ...base, email: "owner@x.co" }), /your own/);
  assert.match(inviteRefusal({ ...base, ownerIsMember: true }), /member of another team/);
});

test("accepting needs the invited address and no other team", () => {
  const invite = { inviteEmail: "a@b.co" };
  const ok = { invite, userEmail: "A@B.co", userIsOwnerOfTeam: false, userIsMember: false };
  assert.equal(acceptRefusal(ok), null);
  assert.match(acceptRefusal({ ...ok, invite: null }), /not valid/);
  assert.match(acceptRefusal({ ...ok, userEmail: "z@z.co" }), /sent to a@b\.co/);
  assert.match(acceptRefusal({ ...ok, userIsMember: true }), /already in a team/);
  assert.match(acceptRefusal({ ...ok, userIsOwnerOfTeam: true }), /team of your own/);
});

test("seats are a plan limit: none by default, editable, unlimited for admins", () => {
  assert.deepEqual([PLAN_LIMITS.free.teamSeats, PLAN_LIMITS.pro.teamSeats], [0, 0]);
  assert.ok(EDITABLE_LIMITS.some((item) => item.key === "teamSeats"));
  assert.equal(validateLimitOverrides({ pro: { teamSeats: 5 } }).ok, true);
  assert.equal(validateLimitOverrides({ pro: { teamSeats: 500 } }).ok, false);
  assert.ok(ADMIN_LIMITS.teamSeats > 100);
  assert.equal(applyLimitOverrides({ pro: { teamSeats: 3 } }).pro.teamSeats, 3);
  assert.equal(applyLimitOverrides({ pro: { teamSeats: 3 } }).free.teamSeats, 0);
});
