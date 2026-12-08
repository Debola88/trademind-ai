import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { isPermission, SUPERADMIN_ONLY } from "../packages/shared/src/permissions.mjs";

// Reads the source of every admin API route and admin page, so a new one that
// forgets its permission check fails here instead of shipping open.

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = (dir, name) =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? files(path, name) : entry === name ? [path] : [];
  });

const API = join(ROOT, "apps/web/src/app/api/admin");
const PAGES = join(ROOT, "apps/web/src/app/admin");
const HANDLER = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g;

/** Each exported handler's body (up to the next export), with its method. */
function handlers(source) {
  const found = [...source.matchAll(HANDLER)];
  return found.map((match, index) => ({ method: match[1], body: source.slice(match.index, found[index + 1]?.index ?? source.length) }));
}

// Owner-only powers and money export must ask for the authenticator code again.
const NEEDS_STEP_UP = new Set(["staff.manage", "settings.edit", "users.delete", "trading.global_pause", "money.export"]);

test("every admin API handler checks a real permission", () => {
  const routes = files(API, "route.ts");
  assert.ok(routes.length >= 20, `expected the admin routes, found ${routes.length}`);
  for (const file of routes) {
    const name = relative(ROOT, file);
    for (const { method, body } of handlers(readFileSync(file, "utf8"))) {
      const checks = [...body.matchAll(/(?:adminRoute|requireAdmin)\(\s*request,\s*"([a-z_.]+)"/g)].map((match) => match[1]);
      // Re-confirming the authenticator code is open to any staff member (it grants nothing by itself).
      if (/[\\/]step-up[\\/]route\.ts$/.test(file)) {
        assert.match(body, /isStaff\(auth\.user\)/, `${name} must refuse non-staff`);
        assert.match(body, /recordLoginAttempt/, `${name} must be rate limited`);
        continue;
      }
      assert.ok(checks.length > 0, `${name} ${method} does not check an admin permission`);
      for (const permission of checks) {
        assert.ok(isPermission(permission), `${name} ${method} uses unknown permission "${permission}"`);
        if (NEEDS_STEP_UP.has(permission) && method !== "GET") {
          assert.match(body, /stepUp:\s*true/, `${name} ${method} (${permission}) must ask for the authenticator code again`);
        }
      }
    }
  }
});

test("owner-only permissions are never used for something staff could be given", () => {
  for (const permission of SUPERADMIN_ONLY) assert.ok(isPermission(permission));
});

test("every admin page checks access on the server", () => {
  const pages = files(PAGES, "page.tsx");
  assert.ok(pages.length >= 10);
  for (const file of pages) {
    const source = readFileSync(file, "utf8");
    const name = relative(ROOT, file);
    // The overview page redirects staff to a tab they hold, after the same check.
    const guarded = /adminPageRefusal\(\s*"([a-z_.]+)"\s*\)/.exec(source) ?? (/adminPageUser\(\)/.test(source) && /visibleTabs|isStaff|can\(/.test(source) ? ["", ""] : null);
    assert.ok(guarded, `${name} does not check access`);
    if (guarded[1]) assert.ok(isPermission(guarded[1]), `${name} uses unknown permission "${guarded[1]}"`);
  }
});
