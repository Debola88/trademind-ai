import { recordLoginAttempt } from "@trademind/api/lib/auth";
import type { AuthUser } from "@trademind/api/lib/auth";
import { getPool, type MarketTimeframe } from "@trademind/api/lib/market-data-store";
import { databaseRunnerDeps } from "@trademind/api/lib/strategy-runner/run";
import { validateStrategy } from "@trademind/shared/strategy-dsl/schema";
import { describeStrategy } from "@/lib/builder/definition";
import type { FlowResult } from "./account-flows";
import { llmConfigured, LlmUnavailableError, structuredCompletion } from "./llm";

// An AI explanation of one signal from the user's own strategy. The model is
// given the strategy's rules as sentences, the signal and the candles before
// it, and asked whether the setup reads as a clean example of those rules.
// It cannot change the direction, levels or what the runner does: the
// strategy's rules decide; this only helps the trader understand.

export type SignalReview = {
  fit: "Clear example" | "Borderline" | "Weak example";
  summary: string;
  reasons: string[];
  riskFlags: string[];
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["fit", "summary", "reasons", "riskFlags"],
  properties: {
    fit: { type: "string", enum: ["Clear example", "Borderline", "Weak example"] },
    summary: { type: "string" },
    reasons: { type: "array", items: { type: "string" } },
    riskFlags: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM =
  "You explain trading signals produced by a trader's own rule-based strategy. You are given the strategy's rules in plain English, " +
  "one signal those rules produced, and the completed candles before it. Judge only how cleanly this setup matches the stated rules " +
  "and what in the supplied candles a careful trader would want to notice (nearby highs or lows, unusually large candles, a stretched move, " +
  "conflicting higher-timeframe structure). Never recommend taking or skipping the trade, never suggest different entry, stop or target levels, " +
  "and never claim knowledge of news, live prices or anything not supplied. Write in plain, concise trader language. At most 4 reasons and 3 risk flags.";

const STORED_TIMEFRAME: Record<string, MarketTimeframe> = { M15: "15min", H1: "1h", H4: "4h", D1: "1day" };

type SignalRow = {
  id: string;
  symbol: string;
  direction: "BUY" | "SELL";
  entry_timeframe: string;
  signal_time: Date;
  entry_reference: string;
  stop_loss: string;
  take_profit: string | null;
  risk_reward: string | null;
  ai_review: SignalReview | null;
  definition: unknown;
};

export async function reviewSignalFlow(user: AuthUser, signalId: string): Promise<FlowResult> {
  const result = await getPool().query<SignalRow>(
    `SELECT s.id, s.symbol, s.direction, s.entry_timeframe, s.signal_time, s.entry_reference::text,
            s.stop_loss::text, s.take_profit::text, s.risk_reward::text, s.ai_review, v.definition
       FROM strategy_signals AS s JOIN tester_strategy_versions AS v ON v.id = s.version_id
      WHERE s.id = $1 AND s.user_id = $2`,
    [signalId, user.id],
  );
  const signal = result.rows[0];
  if (!signal) return { status: 404, body: { error: "That signal was not found." } };
  if (signal.ai_review) return { status: 200, body: { review: signal.ai_review, cached: true } };
  if (!llmConfigured()) return { status: 503, body: { error: "AI explanations are not configured on this server." } };
  if ((await recordLoginAttempt(`signal-review:${user.id}`)) > 20) {
    return { status: 429, body: { error: "You have asked for many explanations recently. Try again in 15 minutes." } };
  }

  const checked = validateStrategy(signal.definition);
  if (!checked.valid) return { status: 409, body: { error: "The rules behind this signal could not be read." } };

  const deps = databaseRunnerDeps(getPool());
  const signalMs = signal.signal_time.getTime();
  const [entry, daily] = await Promise.all([
    deps.loadCandles(signal.symbol, STORED_TIMEFRAME[signal.entry_timeframe] ?? "1h", 400),
    deps.loadCandles(signal.symbol, "1day", 120),
  ]);
  // Only candles up to and including the signal candle: no hindsight.
  const before = (candles: typeof entry, limit: number) =>
    candles.filter((candle) => Date.parse(candle.time) <= signalMs).slice(-limit)
      .map((candle) => [candle.time.slice(0, 16), candle.open, candle.high, candle.low, candle.close]);

  const prompt = {
    rules: describeStrategy(checked.definition),
    signal: {
      market: signal.symbol,
      direction: signal.direction,
      timeframe: signal.entry_timeframe,
      candle: signal.signal_time.toISOString(),
      entryReference: Number(signal.entry_reference),
      stopLoss: Number(signal.stop_loss),
      takeProfit: signal.take_profit === null ? null : Number(signal.take_profit),
      rewardToRisk: signal.risk_reward === null ? null : Number(signal.risk_reward),
    },
    candlesFormat: "[time, open, high, low, close]",
    entryCandles: before(entry, 80),
    dailyCandles: before(daily, 40),
  };

  try {
    const review = await structuredCompletion<SignalReview>({
      name: "strategy_signal_review",
      schema: SCHEMA,
      system: SYSTEM,
      user: JSON.stringify(prompt),
    });
    const clean: SignalReview = {
      fit: review.fit,
      summary: String(review.summary).slice(0, 600),
      reasons: review.reasons.slice(0, 4).map((item) => String(item).slice(0, 240)),
      riskFlags: review.riskFlags.slice(0, 3).map((item) => String(item).slice(0, 240)),
    };
    await getPool().query("UPDATE strategy_signals SET ai_review = $2 WHERE id = $1", [signal.id, JSON.stringify(clean)]);
    return { status: 200, body: { review: clean, cached: false } };
  } catch (error) {
    if (error instanceof LlmUnavailableError) return { status: 503, body: { error: error.message } };
    throw error;
  }
}
