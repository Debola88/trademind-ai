import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RunHistory } from "../apps/web/src/components/tester/run-history.tsx";
import { SavedStrategies } from "../apps/web/src/components/tester/saved-strategies.tsx";
import { testerApi } from "../apps/web/src/lib/tester/api.ts";
import { downsampleCurve } from "../apps/web/src/lib/tester/format.ts";

const point = (index) => ({ trade: index + 1, time: "2026-01-01", total: index });

test("downsampling keeps the first and last points and never exceeds the limit", () => {
  const points = Array.from({ length: 1000 }, (_, index) => point(index));
  const small = downsampleCurve(points, 300);
  assert.equal(small.length, 300);
  assert.equal(small[0], points[0]);
  assert.equal(small.at(-1), points.at(-1));
  assert.ok(small.every((item, index) => index === 0 || item.trade > small[index - 1].trade));

  const short = points.slice(0, 50);
  assert.equal(downsampleCurve(short, 300), short);
  assert.deepEqual(downsampleCurve([], 300), []);
  assert.equal(downsampleCurve(points, 2).length, 2);
  assert.throws(() => downsampleCurve(points, 1), /at least two points/);
});

function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}
const reply = (status, body) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

test("the API client sends the right requests and returns the parsed body", async () => {
  const stub = stubFetch(() => reply(200, { ok: true }));
  try {
    await testerApi.listStrategies();
    await testerApi.saveStrategy({ a: 1 });
    await testerApi.updateStrategy("id-1", { a: 2 });
    await testerApi.deleteStrategy("id-1");
    await testerApi.listRuns();
    await testerApi.getRun("run-1");
    await testerApi.startRun({ definition: { a: 1 }, pairs: ["EUR/USD"], testDays: 60, strategyId: null });
    await testerApi.completeRun("run-1", { error: "Cancelled by the user." });
  } finally {
    stub.restore();
  }
  const summary = stub.calls.map((call) => `${call.init.method ?? "GET"} ${call.url}`);
  assert.deepEqual(summary, [
    "GET /api/tester/strategies",
    "POST /api/tester/strategies",
    "PUT /api/tester/strategies/id-1",
    "DELETE /api/tester/strategies/id-1",
    "GET /api/tester/runs",
    "GET /api/tester/runs/run-1",
    "POST /api/tester/runs",
    "POST /api/tester/runs/run-1/complete",
  ]);
  assert.deepEqual(JSON.parse(stub.calls[1].init.body), { definition: { a: 1 } });
  assert.deepEqual(JSON.parse(stub.calls[6].init.body), {
    definition: { a: 1 },
    pairs: ["EUR/USD"],
    testDays: 60,
    strategyId: null,
  });
  assert.equal(stub.calls[1].init.headers["Content-Type"], "application/json");
  assert.equal(stub.calls[0].init.credentials, "same-origin");
});

test("server messages reach the caller, with sensible fallbacks", async () => {
  let stub = stubFetch(() => reply(403, { error: "You have used all 5 tests for this month." }));
  try {
    await assert.rejects(
      testerApi.startRun({ definition: {}, pairs: ["EUR/USD"], testDays: 60 }),
      /You have used all 5 tests for this month\./,
    );
  } finally {
    stub.restore();
  }
  stub = stubFetch(() => reply(500, "<html>boom</html>"));
  try {
    await assert.rejects(testerApi.listRuns(), /The request failed \(HTTP 500\)\./);
  } finally {
    stub.restore();
  }
  stub = stubFetch(() => {
    throw new TypeError("network down");
  });
  try {
    await assert.rejects(testerApi.listRuns(), /Could not reach the server/);
  } finally {
    stub.restore();
  }
});

const noop = () => {};
const strategy = (id, name) => ({ id, name, definition: {}, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z" });

test("the saved-strategies panel shows the list, the open strategy and plan limits", () => {
  const render = (props) =>
    renderToStaticMarkup(
      createElement(SavedStrategies, {
        strategies: [strategy("a", "My EMA"), strategy("b", "Pullback")],
        limit: 2,
        currentId: "a",
        busy: false,
        error: null,
        canSave: true,
        onSave: noop,
        onSaveAsNew: noop,
        onLoad: noop,
        onDelete: noop,
        ...props,
      }),
    );
  const full = render({});
  assert.ok(full.includes("My EMA") && full.includes("Pullback"));
  assert.ok(full.includes("(open)"));
  assert.ok(full.includes("up to 2 saved strategies (2 used)"));
  assert.ok(full.includes("You have reached your plan&#x27;s limit") || full.includes("You have reached your plan's limit"));
  assert.ok(full.includes("Save changes"));
  assert.ok(full.includes("Save as new"));

  assert.ok(render({ strategies: [], currentId: null, limit: null }).includes("Nothing saved yet."));
  assert.ok(render({ strategies: null }).includes("Loading…"));
  assert.ok(render({ error: "Your plan allows 2 saved strategies." }).includes("Your plan allows 2 saved strategies."));
  assert.ok(render({ canSave: false }).includes("Fix the errors above before saving."));
});

test("the history panel summarises finished and unfinished tests", () => {
  const run = (overrides) => ({
    id: "r1",
    status: "completed",
    strategyName: "My EMA",
    entryTimeframe: "H1",
    pairs: ["EUR/USD", "GBP/USD"],
    testDays: 60,
    createdAt: "2026-11-02T10:15:00.000Z",
    tradeCount: 228,
    avgR: -0.186,
    gatePassed: false,
    ...overrides,
  });
  const html = renderToStaticMarkup(
    createElement(RunHistory, {
      runs: [
        run({}),
        run({ id: "r2", status: "failed", tradeCount: null, avgR: null, gatePassed: null }),
        run({ id: "r3", status: "started", tradeCount: null, avgR: null, gatePassed: null }),
      ],
      viewingId: "r1",
      busy: false,
      error: null,
      onView: noop,
      onReuseRules: noop,
    }),
  );
  assert.ok(html.includes("2026-11-02 10:15"));
  assert.ok(html.includes("EUR/USD, GBP/USD"));
  assert.ok(html.includes("-0.19R"));
  assert.ok(html.includes("Not passed"));
  assert.ok(html.includes("Failed or cancelled"));
  assert.ok(html.includes("Running or unfinished"));
  // Only finished tests can show a report; every test can reload its rules.
  assert.equal(html.split("View report").length - 1, 1);
  assert.equal(html.split("Use these rules").length - 1, 3);

  const empty = renderToStaticMarkup(
    createElement(RunHistory, { runs: [], viewingId: null, busy: false, error: null, onView: noop, onReuseRules: noop }),
  );
  assert.ok(empty.includes("No tests yet."));
});
