import assert from "node:assert/strict";
import test from "node:test";
import { translateFlow, usableQuestions } from "../apps/web/src/lib/server/nl-strategy-flows.ts";
import { applyMergePatch, adjustableNumbers, setNumberAt } from "../packages/shared/src/nl-strategy/patch.mjs";
import { buildGuidedStrategy, GUIDED_STEPS } from "../packages/shared/src/nl-strategy/guided.mjs";
import { ENVELOPE_SCHEMA, formatReference, systemPrompt } from "../packages/shared/src/nl-strategy/prompt.mjs";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { getPreset } from "../packages/shared/src/strategy-dsl/presets.mjs";

const user = { id: "u1", email: "t@example.com", role: "user", plan: "pro" };
const good = getPreset("official-trend-pullback").definition;

function envelope(definition, extra = {}) {
  return {
    definitionJson: typeof definition === "string" ? definition : JSON.stringify(definition),
    summary: "Buys pullbacks in a daily uptrend.",
    assumptions: [{ phrase: "strong trend", interpretedAs: "Daily close above the 200 EMA", path: "entry.long" }],
    questions: [],
    unsupported: [],
    ...extra,
  };
}

function deps(replies, overrides = {}) {
  const calls = [];
  const recorded = [];
  return {
    calls,
    recorded,
    enabled: () => true,
    configured: () => true,
    model: () => "test-model",
    usedToday: async () => 0,
    record: async (entry) => { recorded.push(entry); },
    complete: async (request) => {
      calls.push(request);
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    ...overrides,
  };
}

const description = { text: "Buy pullbacks to the 20 EMA when the daily trend is up, 2R target." };

test("a valid first answer is returned with its assumptions and recorded", async () => {
  const d = deps([envelope(good)]);
  const result = await translateFlow(user, description, d);
  assert.equal(result.status, 200);
  assert.equal(result.body.definition.meta.name, good.meta.name);
  assert.equal(result.body.assumptions[0].phrase, "strong trend");
  assert.deepEqual(result.body.usage, { used: 1, limit: 2 });
  assert.equal(d.recorded[0].valid, true);
  assert.equal(d.calls.length, 1);
});

test("invalid rules are sent back with the exact errors, then accepted once fixed", async () => {
  const broken = { ...good, stop: { type: "atr", multiple: 99 } };
  const d = deps([envelope(broken), envelope(good)]);
  const result = await translateFlow(user, description, d);
  assert.equal(result.status, 200);
  assert.equal(d.calls.length, 2);
  assert.match(d.calls[1].user, /stop\.multiple: Must be a number between 0\.1 and 20/);
  assert.equal(d.calls[1].history.length, 2, "the failed attempt is part of the conversation");
  assert.equal(d.recorded[0].repairRounds, 1);
});

test("rules that never validate are refused, not shown", async () => {
  const d = deps([envelope("{not json"), envelope("{}"), envelope({ meta: {} })]);
  const result = await translateFlow(user, description, d);
  assert.equal(result.status, 422);
  assert.equal(d.calls.length, 3);
  assert.equal(d.recorded[0].valid, false);
  assert.equal(result.body.definition, undefined);
});

test("Pro only, two a day, unlimited for admins; the switch and the input length are checked before any AI call", async () => {
  const d = deps([envelope(good)], { usedToday: async () => 2 });
  assert.equal((await translateFlow(user, description, d)).status, 429, "Pro: the third of the day is refused");
  const free = await translateFlow({ ...user, plan: "free" }, description, d);
  assert.equal(free.status, 403, "Free (trial over): not included");
  assert.equal(free.body.code, "PRO_REQUIRED");
  assert.equal((await translateFlow(user, description, deps([], { enabled: () => false }))).status, 404);
  assert.equal((await translateFlow(user, { text: "buy" }, deps([]))).status, 400);
  assert.equal(d.calls.length, 0);

  const admin = deps([envelope(good)], { usedToday: async () => 500 });
  const result = await translateFlow({ ...user, role: "superadmin", plan: "free" }, description, admin);
  assert.equal(result.status, 200, "admins are not limited");
  assert.equal(result.body.usage.limit, null);
});

test("editing sends the current rules and is recorded as an edit", async () => {
  const d = deps([envelope({ ...good, target: { type: "rr", r: 3 } })]);
  const result = await translateFlow(user, { text: "Make the target 3R instead.", existingDefinition: good }, d);
  assert.equal(result.body.mode, "edit");
  assert.equal(result.body.definition.target.r, 3);
  assert.match(d.calls[0].user, /current strategy definition/);
  assert.equal(d.recorded[0].mode, "edit");
});

test("question choices that would break the rules are dropped", () => {
  const questions = usableQuestions(good, [
    {
      question: "Where should the stop go?",
      choices: [
        { label: "1.5 × ATR", patchJson: JSON.stringify({ stop: { type: "atr", multiple: 1.5, longSeries: null, shortSeries: null, bufferAtr: null } }) },
        { label: "Broken", patchJson: JSON.stringify({ stop: { type: "nonsense" } }) },
        { label: "20 pips", patchJson: JSON.stringify({ stop: { type: "pips", pips: 20, longSeries: null, shortSeries: null, bufferAtr: null } }) },
        { label: "Unreadable", patchJson: "{" },
      ],
    },
    { question: "Only one good choice?", choices: [{ label: "x", patchJson: "{}" }, { label: "y", patchJson: JSON.stringify({ target: { type: "bad" } }) }] },
  ]);
  assert.equal(questions.length, 1);
  assert.deepEqual(questions[0].choices.map((choice) => choice.label), ["1.5 × ATR", "20 pips"]);
});

test("merge patches merge objects, replace values and delete with null", () => {
  assert.deepEqual(applyMergePatch({ a: { b: 1, c: 2 }, d: 3 }, { a: { b: 5, c: null }, e: [1] }), { a: { b: 5 }, d: 3, e: [1] });
  const original = { stop: { type: "atr", multiple: 1 } };
  applyMergePatch(original, { stop: { multiple: 2 } });
  assert.equal(original.stop.multiple, 1, "the input is never mutated");
});

test("adjustable numbers cover indicator settings, risk and condition thresholds", () => {
  const definition = buildGuidedStrategy({ entry: "rsiReversal", stop: "atr", target: "r3" });
  const labels = adjustableNumbers(definition).map((item) => item.label);
  assert.ok(labels.includes("rsi14 period"));
  assert.ok(labels.includes("Stop distance (× ATR)"));
  assert.ok(labels.includes("Target (× risk)"));
  assert.ok(labels.some((label) => label.startsWith("Buy: rsi14 crossesAbove")));
  const target = adjustableNumbers(definition).find((item) => item.label === "Target (× risk)");
  assert.equal(setNumberAt(definition, target.path, 4).target.r, 4);
  assert.equal(definition.target.r, 3);
});

test("every combination of guided answers builds valid rules with both sides", () => {
  const options = GUIDED_STEPS.map((step) => step.options.map((option) => option.id));
  let checked = 0;
  const visit = (index, answers) => {
    if (index === options.length) {
      const definition = buildGuidedStrategy({ ...answers, riskPercent: 0.5, maxDailyLosses: 2, flatForWeekend: true });
      const result = validateStrategy(definition);
      assert.ok(result.valid, `${JSON.stringify(answers)}: ${JSON.stringify(result.errors)}`);
      assert.ok(definition.entry.long && definition.entry.short);
      checked += 1;
      return;
    }
    for (const id of options[index]) visit(index + 1, { ...answers, [GUIDED_STEPS[index].id]: id });
  };
  visit(0, {});
  assert.equal(checked, options.reduce((product, list) => product * list.length, 1));
});

test("the prompt describes the format from the validator's own tables", () => {
  const reference = formatReference();
  for (const type of ["ema", "rsi", "donchian", "structureTrend", "pattern"]) assert.match(reference, new RegExp(`- ${type}`));
  assert.match(systemPrompt(), /unsupported/);
  assert.deepEqual(ENVELOPE_SCHEMA.required, ["definitionJson", "summary", "assumptions", "questions", "unsupported"]);
});
