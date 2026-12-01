import type { AuthUser } from "@trademind/api/lib/auth";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { getPool } from "@trademind/api/lib/market-data-store";
import { isEnabled } from "@trademind/shared/flags";
import { applyMergePatch } from "@trademind/shared/nl-strategy/patch";
import {
  ENVELOPE_SCHEMA,
  MAX_DESCRIPTION_LENGTH,
  MAX_REPAIR_ROUNDS,
  repairMessage,
  systemPrompt,
  userMessage,
  type Envelope,
} from "@trademind/shared/nl-strategy/prompt";
import { validateStrategy, type StrategyDefinition, type ValidationError } from "@trademind/shared/strategy-dsl/schema";
import type { FlowResult } from "./account-flows";
import { track } from "@trademind/api/lib/analytics/track";
import { EVENTS } from "@trademind/shared/analytics/events";
import { llmConfigured, LlmUnavailableError, structuredCompletion, type StructuredCompletion } from "./llm";

// "Describe your strategy in words." The model drafts a definition; the
// validator decides whether it is one. Up to MAX_REPAIR_ROUNDS follow-ups send
// the exact validation errors back. Question choices are applied and
// validated here too, and any choice that would break the rules is dropped,
// so every button the trader sees leads to a valid strategy.

export type TranslatedQuestion = { question: string; choices: Array<{ label: string; patch: unknown }> };

export type Translation = {
  definition: StrategyDefinition;
  summary: string;
  assumptions: Envelope["assumptions"];
  questions: TranslatedQuestion[];
  unsupported: string[];
};

export type TranslateDeps = {
  enabled: () => boolean;
  configured: () => boolean;
  complete: StructuredCompletion;
  /** Translations so far this UTC day. */
  usedToday: (userId: string) => Promise<number>;
  record: (entry: { userId: string; mode: "create" | "edit"; text: string; output: unknown; valid: boolean; repairRounds: number; model: string; error?: string }) => Promise<void>;
  model: () => string;
};

export const realTranslateDeps: TranslateDeps = {
  enabled: () => isEnabled("nlStrategy"),
  configured: llmConfigured,
  complete: structuredCompletion,
  async usedToday(userId) {
    const result = await getPool().query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM nl_translations
        WHERE user_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [userId],
    );
    return Number(result.rows[0]?.count ?? 0);
  },
  async record(entry) {
    await getPool().query(
      `INSERT INTO nl_translations (user_id, mode, input_text, output, valid, repair_rounds, model, error)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)`,
      [entry.userId, entry.mode, entry.text, JSON.stringify(entry.output ?? null), entry.valid, entry.repairRounds, entry.model, entry.error ?? null],
    );
  },
  model: () => process.env.OPENAI_STRATEGY_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini",
};

function parseDefinition(envelope: Envelope): { definition: StrategyDefinition | null; errors: ValidationError[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(envelope.definitionJson);
  } catch {
    return { definition: null, errors: [{ path: "definitionJson", message: "Not valid JSON." }] };
  }
  const checked = validateStrategy(parsed);
  return checked.valid ? { definition: checked.definition, errors: [] } : { definition: null, errors: checked.errors.slice(0, 12) };
}

/** Keeps only choices that produce valid rules; drops questions left with fewer than two. */
export function usableQuestions(definition: StrategyDefinition, questions: Envelope["questions"]): TranslatedQuestion[] {
  const result: TranslatedQuestion[] = [];
  for (const item of questions.slice(0, 4)) {
    const choices: TranslatedQuestion["choices"] = [];
    for (const choice of item.choices.slice(0, 4)) {
      let patch: unknown;
      try {
        patch = JSON.parse(choice.patchJson);
      } catch {
        continue;
      }
      if (validateStrategy(applyMergePatch(definition, patch)).valid) {
        choices.push({ label: String(choice.label).slice(0, 120), patch });
      }
    }
    if (choices.length >= 2) result.push({ question: String(item.question).slice(0, 240), choices });
  }
  return result;
}

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

export async function translateFlow(user: AuthUser, body: unknown, deps = realTranslateDeps): Promise<FlowResult> {
  if (!deps.enabled()) return { status: 404, body: { error: "Describing strategies in words is not available yet." } };
  if (!deps.configured()) return { status: 503, body: { error: "The AI is not configured on this server." } };

  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const description = typeof input.text === "string" ? input.text.trim() : "";
  if (description.length < 10) return { status: 400, body: { error: "Describe your strategy in at least a sentence: when you enter, where your stop goes and how you take profit." } };
  if (description.length > MAX_DESCRIPTION_LENGTH) return { status: 400, body: { error: `Keep the description under ${MAX_DESCRIPTION_LENGTH} characters.` } };

  let existingDefinition: StrategyDefinition | undefined;
  if (input.existingDefinition !== undefined && input.existingDefinition !== null) {
    const checked = validateStrategy(input.existingDefinition);
    if (!checked.valid) return { status: 400, body: { error: "The strategy to change is not valid." } };
    existingDefinition = checked.definition;
  }
  const mode = existingDefinition ? "edit" : "create";

  const { limits } = getEntitlements(user);
  const limit = limits.translationsPerDay;
  if (limit === 0) {
    return { status: 403, body: { error: "Describing strategies in words is part of Pro. Upgrade on the Billing page to use it. The guided builder and the visual builder are always available.", code: "PRO_REQUIRED" } };
  }
  const used = await deps.usedToday(user.id);
  if (limit !== null && used >= limit) {
    return { status: 429, body: { error: `You have described ${limit} strategies today, the daily limit. You can describe more after 00:00 UTC. The guided builder and the visual builder are always available.` } };
  }

  const model = deps.model();
  const history: Array<{ role: "user" | "assistant"; content: string }> = [];
  let message = userMessage({ text: description, existingDefinition });
  let envelope: Envelope | null = null;
  let definition: StrategyDefinition | null = null;
  let errors: ValidationError[] = [];
  let rounds = 0;

  try {
    for (rounds = 0; rounds <= MAX_REPAIR_ROUNDS; rounds += 1) {
      envelope = await deps.complete<Envelope>({
        name: "strategy_translation",
        schema: ENVELOPE_SCHEMA as Record<string, unknown>,
        system: systemPrompt(),
        user: message,
        history,
        model,
        timeoutMs: 40_000,
      });
      ({ definition, errors } = parseDefinition(envelope));
      if (definition) break;
      history.push({ role: "user", content: message }, { role: "assistant", content: JSON.stringify(envelope) });
      message = repairMessage(errors);
    }
  } catch (error) {
    if (error instanceof LlmUnavailableError) {
      await deps.record({ userId: user.id, mode, text: description, output: null, valid: false, repairRounds: rounds, model, error: error.message });
      return { status: 503, body: { error: "The AI could not be reached. Try again, or use the guided builder." } };
    }
    throw error;
  }

  if (!definition || !envelope) {
    await deps.record({ userId: user.id, mode, text: description, output: envelope, valid: false, repairRounds: rounds, model, error: errors.map((e) => `${e.path}: ${e.message}`).join("; ") });
    return {
      status: 422,
      body: { error: "We could not turn that into rules the tester can run. Try naming the entry signal, the stop and the target more specifically, or use the guided builder." },
    };
  }

  const translation: Translation = {
    definition,
    summary: text(envelope.summary, 600),
    assumptions: envelope.assumptions.slice(0, 12).map((item) => ({
      phrase: text(item.phrase, 160),
      interpretedAs: text(item.interpretedAs, 300),
      path: text(item.path, 80),
    })),
    questions: usableQuestions(definition, envelope.questions),
    unsupported: envelope.unsupported.slice(0, 10).map((item) => text(item, 240)).filter(Boolean),
  };
  await deps.record({ userId: user.id, mode, text: description, output: translation, valid: true, repairRounds: Math.min(rounds, MAX_REPAIR_ROUNDS), model });
  void track(user.id, EVENTS.strategyTranslated, { mode, questions: translation.questions.length, unsupported: translation.unsupported.length });
  return {
    status: 200,
    body: { ...translation, mode, usage: { used: used + 1, limit } },
  };
}
