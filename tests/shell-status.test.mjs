import assert from "node:assert/strict";
import test from "node:test";
import { describeConnections, initialsOf } from "../apps/web/src/components/shell/account-status-card.tsx";

const connection = (environment, status = "active") => ({ environment, status });

test("the sidebar describes broker connections, ignoring disconnected ones", () => {
  assert.equal(describeConnections([]), "None");
  assert.equal(describeConnections([connection("practice"), connection("practice"), connection("live")]), "2 practice, 1 live");
  assert.equal(describeConnections([connection("live", "error")]), "1 live", "an account with an error still counts until it is removed");
  assert.equal(describeConnections([connection("practice", "disconnected")]), "None");
});

test("avatar initials come from the email's name part", () => {
  assert.equal(initialsOf("ada.lovelace@example.com"), "AD");
  assert.equal(initialsOf("x@y.z"), "X");
  assert.equal(initialsOf("@nothing"), "?");
});
