# Strategies from plain English

Three ways to create a strategy end on the same review screen
(`apps/web/src/components/nl-strategy/`):

| Way | Code | AI? |
|---|---|---|
| Describe it in words | `prompt.mjs` + `apps/web/src/lib/server/nl-strategy-flows.ts` | Yes |
| Answer six questions | `guided.mjs` | No |
| Build it rule by rule | the visual builder in `/tester` | No |

## Translation, step by step

1. The trader's text goes to the model with `systemPrompt()`, which describes the
   rule format from the validator's own tables (so the two cannot drift apart).
2. The model answers in `ENVELOPE_SCHEMA`: the rules as a JSON string, a summary,
   assumptions (their phrase → the concrete rule chosen), questions with choices
   (each a JSON merge patch) and anything that cannot be tested.
3. The rules are parsed and run through `validateStrategy()`. On failure the exact
   errors go back to the model, at most `MAX_REPAIR_ROUNDS` times. Rules that never
   validate are refused with a clear message, never shown.
4. Every question choice is applied and validated; choices that would break the
   rules are dropped, and a question with fewer than two good choices is removed.
5. Each request is logged in `nl_translations` (for the monthly allowance in
   `PLAN_LIMITS.translationsPerMonth` and to review quality).

Editing in words sends the current rules with the instruction; the review screen
then shows what changed as sentences.

## Invariants

- The model drafts; the validator decides. The interpreter that tests and runs a
  strategy only ever sees validated rules.
- Nothing the trader said is silently dropped: it is a rule, an assumption shown
  to them, or listed under "Not included, because it cannot be tested".
- The guided builder is tested over every combination of answers.

Switch on with `NEXT_PUBLIC_NL_STRATEGY_ENABLED=true` (needs `OPENAI_API_KEY`).
`OPENAI_STRATEGY_MODEL` picks a stronger model for translation without changing
the one used for explanations.
