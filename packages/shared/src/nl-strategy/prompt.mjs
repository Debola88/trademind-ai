// Turning a trader's own words into a strategy definition.
//
// The language model only drafts. Everything it returns is parsed and checked
// by the same validateStrategy() the tester uses, and anything that fails is
// sent back with the exact errors for repair. A definition that never
// validates is never shown as a strategy.
//
// The model answers in a fixed envelope (ENVELOPE_SCHEMA). The rules travel
// as a JSON string because their shape (named indicators, nested conditions)
// cannot be expressed in a strict response schema; validation covers that.

import { LIMITS, SERIES_TYPES, TIMEFRAMES, ENTRY_TIMEFRAMES } from "../strategy-dsl/schema.mjs";
import { getPreset } from "../strategy-dsl/presets.mjs";

export const MAX_DESCRIPTION_LENGTH = 4_000;
export const MAX_REPAIR_ROUNDS = 2;

/** The strict response format requested from the model. */
export const ENVELOPE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["definitionJson", "summary", "assumptions", "questions", "unsupported"],
  properties: {
    definitionJson: { type: "string", description: "The complete strategy definition as a JSON string." },
    summary: { type: "string", description: "One or two sentences: the strategy as understood." },
    assumptions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["phrase", "interpretedAs", "path"],
        properties: {
          phrase: { type: "string", description: "The trader's own words." },
          interpretedAs: { type: "string", description: "The concrete rule chosen for them." },
          path: { type: "string", description: "Where in the definition, e.g. entry.long or stop." },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "choices"],
        properties: {
          question: { type: "string" },
          choices: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "patchJson"],
              properties: {
                label: { type: "string" },
                patchJson: { type: "string", description: "A JSON merge patch applied to the definition if chosen." },
              },
            },
          },
        },
      },
    },
    unsupported: {
      type: "array",
      items: { type: "string" },
      description: "Parts of the description the rule format cannot test (news, fundamentals, order flow, discretion).",
    },
  },
});

function seriesReference() {
  return Object.entries(SERIES_TYPES)
    .map(([type, spec]) => {
      const params = Object.entries(spec.params)
        .map(([name, allowed]) =>
          Array.isArray(allowed) && typeof allowed[0] === "number" ? `${name} ${allowed[0]}-${allowed[1]}` : `${name}: ${allowed.join("|")}`,
        )
        .join(", ");
      return `- ${type}${params ? ` (${params})` : ""}`;
    })
    .join("\n");
}

/** A short, exact description of the rule format, built from the validator's own tables. */
export function formatReference() {
  return `STRATEGY FORMAT (JSON). Root keys: meta, entryTimeframe, series, entry, stop, target, exits, timeStopCandles, filters, risk.
- meta: { name (max ${LIMITS.maxNameLength} chars), description? }
- entryTimeframe: ${ENTRY_TIMEFRAMES.join(" | ")}. Signals are decided on each closed candle of this timeframe.
- series: object of named indicators, name = letters/digits/_ starting with a letter. Each: { type, timeframe?, ...params }.
  timeframe is one of ${TIMEFRAMES.join(", ")} and may not be shorter than entryTimeframe. Omit it for the entry timeframe.
  Types and params:
${seriesReference()}
  Notes: price needs field (open|high|low|close). highest/lowest default source high/low. structureTrend is +1 in an uptrend, -1 in a downtrend. ibs is where the close sits in the candle's range, 0 (low) to 1 (high).
  pattern is 1 when the candle pattern is present, else 0. Multi-line indicators pick a line with output.
  At most ${LIMITS.maxSeries} series.
- entry: { long?: condition, short?: condition }. Give both sides when the trader trades both directions (mirror the rules).
- condition: { all: [conditions] } | { any: [conditions] } | { not: condition }
  | { op: ">"|">="|"<"|"<="|"crossesAbove"|"crossesBelow", left: operand, right: operand }
  | { op: "between", value: operand, low: operand, high: operand }
  | { op: "rising"|"falling", series: name, candles: 1-${LIMITS.maxOffset} }
  operand: a number, a series name, or { series: name, offset: 0-${LIMITS.maxOffset} } (offset 1 = the previous candle).
  Max nesting ${LIMITS.maxConditionDepth}, max ${LIMITS.maxConditionNodes} nodes.
- stop (required): { type: "atr", multiple, period? } | { type: "signalCandle", bufferAtr? } | { type: "swing", longSeries (swing low OR lowest-low series), shortSeries (swing high OR highest-high series), bufferAtr? }
  | { type: "pips", pips } (FX) | { type: "points", points } (CFDs). Any stop may add maxStopAtr to skip trades with too wide a stop.
- target (required): { type: "rr", r } | { type: "atr", multiple } | { type: "level", longSeries, shortSeries } | { type: "none" } (then give exits or timeStopCandles).
- exits?: { long?: [conditions], short?: [conditions] }: close the trade at a candle close when a condition is true (max ${LIMITS.maxExits} each).
- timeStopCandles?: close after N entry candles.
- filters?: { sessions?: [{ startHour 0-23, endHour 1-24 }] (UTC), days?: [0-6] (0 = Sunday), minRewardRisk?, avoidWeekendHold?: boolean, avoidOpenGapMinutes? 15-240, avoidNews? { events: ["us_morning" 08:30 New York | "us_afternoon" 14:00 New York | "uk_morning" | "euro_morning"], minutesBefore 0-120, minutesAfter 0-120 } (no entries near the usual release times of major data; there is no real calendar, so describe it that way), confirmCandles? 1-10 (only when the user asks to wait for confirmation: the entry rules must still hold that many candles after the setup) }
  Common sessions in UTC: London 7-16, New York 12-21, Asia 0-8.
- risk?: { riskPercent? (default 1), maxDailyLosses? }`;
}

function example(presetId) {
  return JSON.stringify(getPreset(presetId).definition);
}

export function systemPrompt() {
  return `You turn a trader's description of their strategy into an exact, testable definition in CorraTrade's rule format.

${formatReference()}

HOW TO WORK
1. Use only the format above. Never invent indicator types, fields or values outside the stated ranges.
2. Translate faithfully. Where the trader is vague ("strong trend", "good pullback", "tight stop"), choose a common, concrete reading,
   and record it in assumptions (their exact phrase, what you chose, and the definition path).
3. Ask a question only for a decision that changes results materially and that you could not reasonably assume (for example, no stop
   was described at all). Each question has 2-4 choices; each choice's patchJson is a JSON merge patch on the definition
   (objects merge, a value replaces, null deletes). Your definition must already contain the first choice applied.
4. List in unsupported anything that cannot be expressed: news, economic events, fundamentals, sentiment, order flow, volume,
   other markets, discretion ("if it looks right"). Never silently drop a part of the description.
5. If no stop is described, use { "type": "atr", "multiple": 1.5 } and ask. If no target, use { "type": "rr", "r": 2 } and ask.
6. Give meaningful series names (ema50, dailyTrend, rsi14). Keep meta.name short, in the trader's terms.
7. The definition decides trades exactly as written, so be precise about which candle (offset) and timeframe each comparison uses.

EXAMPLES OF VALID DEFINITIONS
${example("official-trend-pullback")}
${example("ema-breakout-swing")}`;
}

/** The first message: the description, and for edits, the current rules. */
export function userMessage({ text, existingDefinition }) {
  if (existingDefinition) {
    return `Here is the trader's current strategy definition:
${JSON.stringify(existingDefinition)}

Change it as they ask below. Keep everything they did not ask to change exactly as it is.
Their request:
"""${text}"""`;
  }
  return `The trader's description of their strategy:
"""${text}"""`;
}

/** The follow-up when the definition failed validation. */
export function repairMessage(problems) {
  return `That definition is not valid. Fix exactly these problems and return the full envelope again, changing nothing else:
${problems.map((problem) => `- ${problem.path || "definition"}: ${problem.message}`).join("\n")}`;
}
