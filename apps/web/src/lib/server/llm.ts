import OpenAI from "openai";

// The one place the app talks to a language model. Everything else asks for
// structured JSON through `structuredCompletion`, so switching provider or
// model (for cost or quality) changes only this file and two env variables:
//
//   LLM_PROVIDER   "openai" (the only one wired today)
//   OPENAI_MODEL   default model; per-task overrides such as
//                  OPENAI_STRATEGY_MODEL are passed in by the caller.
//
// The model never decides trades. Callers use it to explain or translate, and
// validate everything it returns.

export class LlmUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmUnavailableError";
  }
}

export type StructuredRequest = {
  /** Short identifier for the response schema, e.g. "strategy_signal_review". */
  name: string;
  schema: Record<string, unknown>;
  system: string;
  user: string;
  /** Earlier turns, oldest first, for follow-ups such as repair requests. */
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  model?: string;
  timeoutMs?: number;
};

export function llmConfigured() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export type StructuredCompletion = <T>(request: StructuredRequest) => Promise<T>;

export async function structuredCompletion<T>(request: StructuredRequest): Promise<T> {
  const provider = process.env.LLM_PROVIDER ?? "openai";
  if (provider !== "openai") throw new LlmUnavailableError(`LLM provider "${provider}" is not supported yet.`);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new LlmUnavailableError("OPENAI_API_KEY is not configured on the server.");

  const client = new OpenAI({ apiKey });
  const completion = await client.chat.completions.create(
    {
      model: request.model || process.env.OPENAI_MODEL || "gpt-4o-mini",
      response_format: { type: "json_schema", json_schema: { name: request.name, strict: true, schema: request.schema } },
      messages: [
        { role: "system", content: request.system },
        ...(request.history ?? []),
        { role: "user", content: request.user },
      ],
    },
    { signal: AbortSignal.timeout(request.timeoutMs ?? 20_000) },
  );
  const content = completion.choices[0]?.message.content;
  if (!content) throw new LlmUnavailableError("The model returned no answer.");
  try {
    return JSON.parse(content) as T;
  } catch {
    throw new LlmUnavailableError("The model returned an unreadable answer.");
  }
}
