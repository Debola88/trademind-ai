export type AiSignalVerdict =
  | "Strong Buy"
  | "Strong Sell"
  | "Wait / Monitor"
  | "Weak Buy"
  | "Weak Sell";

export function normalizeAiVerdict(
  verdict: AiSignalVerdict | "BUY" | "SELL" | "WAIT" | string,
): AiSignalVerdict {
  switch (verdict) {
    case "BUY":
      return "Weak Buy";
    case "SELL":
      return "Weak Sell";
    case "WAIT":
      return "Wait / Monitor";
    case "Strong Buy":
    case "Weak Buy":
    case "Strong Sell":
    case "Weak Sell":
    case "Wait / Monitor":
      return verdict;
    default:
      return "Wait / Monitor";
  }
}

export type AiSignalAnalysis = {
  source: "openai" | "local-rules";
  verdict: AiSignalVerdict;
  confidenceScore: number;
  summary: string;
  reasons: string[];
  riskFlags: string[];
  suggestedAction: "Wait" | "Monitor" | "Consider entry";
};

export function analyzeSignalWithAi({
  direction,
  dailyTrend,
  pullbackDetected,
  entryConfirmation,
  riskValidation,
  rsi14,
  atr14,
  price,
  stop,
  target,
  ruleScore,
}: {
  direction: "BUY" | "SELL" | "WAIT";
  dailyTrend: "Bullish" | "Bearish" | "Neutral";
  pullbackDetected: "Detected" | "Not detected" | "Not evaluated";
  entryConfirmation: "Confirmed" | "Waiting" | "Stale data" | "Not monitored";
  riskValidation: "Passed" | "Failed";
  rsi14: number;
  atr14: number;
  price: number;
  stop: number;
  target: number;
  ruleScore: number;
}): AiSignalAnalysis {
  const reasons: string[] = [];
  const riskFlags: string[] = [];

  let score = 55;

  if (direction === "BUY" || direction === "SELL") {
    score += 20;
    reasons.push(
      direction === "BUY"
        ? "The trend and the setup alignment support a bullish continuation."
        : "The trend and the setup alignment support a bearish continuation.",
    );
  } else {
    score -= 14;
    reasons.push("The trade remains unresolved because confirmation is still waiting.");
  }

  if (dailyTrend === "Bullish" || dailyTrend === "Bearish") {
    score += 10;
    reasons.push(
      dailyTrend === "Bullish"
        ? "The daily trend is bullish, which is supportive of a continuation trade."
        : "The daily trend is bearish, which is supportive of a continuation trade.",
    );
  } else {
    score -= 8;
    reasons.push("The daily trend is neutral, so the edge is reduced.");
  }

  if (pullbackDetected === "Detected") {
    score += 12;
    reasons.push("A valid lower-timeframe pullback is present, which supports the continuation idea.");
  } else if (pullbackDetected === "Not detected") {
    score -= 12;
    reasons.push("The pullback check is not yet confirmed, so the setup is weaker.");
  } else {
    riskFlags.push("The available data was insufficient to evaluate the pullback conditions.");
    reasons.push("The pullback conditions could not be evaluated with the available data.");
  }

  if (entryConfirmation === "Confirmed") {
    score += 12;
    reasons.push("Fresh monitoring data confirms price inside the planned entry zone.");
  } else if (entryConfirmation === "Waiting") {
    score -= 10;
    reasons.push("Fresh monitoring data is available, but price has not confirmed inside the entry zone.");
  } else if (entryConfirmation === "Stale data") {
    score -= 14;
    reasons.push("Monitoring candles are stale, so current entry confirmation cannot be assessed.");
    riskFlags.push("Do not treat the directional setup as a confirmed entry while monitoring candles are stale.");
  } else {
    score -= 12;
    reasons.push("This signal path does not monitor a live entry zone.");
    riskFlags.push("Entry confirmation is not monitored for this signal.");
  }

  if (riskValidation === "Passed") {
    score += 16;
    reasons.push("Risk is valid and within the configured paper-trade envelope.");
  } else {
    score -= 18;
    reasons.push("Risk validation failed, which reduces the setup quality.");
  }

  if (rsi14 >= 55 && rsi14 <= 70) {
    score += 8;
    reasons.push("Momentum is constructive without being overextended.");
  } else if (rsi14 > 70 || rsi14 < 30) {
    score -= 8;
    riskFlags.push("Momentum is stretched and may be vulnerable to reversal.");
  }

  if (Number.isFinite(atr14) && atr14 <= 0) {
    score -= 12;
    riskFlags.push("ATR is effectively zero, which suggests a low-volatility or invalid setup.");
  }

  if (Number.isFinite(stop) && Number.isFinite(target) && stop !== target) {
    const riskDistance = Math.abs(price - stop);
    const rewardDistance = Math.abs(target - price);
    if (riskDistance > 0 && rewardDistance / riskDistance < 1.5) {
      score -= 6;
      riskFlags.push("The reward profile is thin relative to the stop distance.");
    }
  }

  if (direction === "WAIT") {
    riskFlags.push("The strategy is waiting for confirmation before entry.");
  }

  const normalizedScore = Math.max(0, Math.min(100, Math.round(Math.min(score, ruleScore + 12))));

  if (
    normalizedScore >= 82 &&
    direction !== "WAIT" &&
    entryConfirmation === "Confirmed"
  ) {
    const verdict: AiSignalVerdict = direction === "BUY" ? "Strong Buy" : "Strong Sell";
    const suggestedAction: AiSignalAnalysis["suggestedAction"] = "Consider entry";
    return {
      source: "local-rules",
      verdict,
      confidenceScore: normalizedScore,
      summary:
        "The local rule-based review sees a strong continuation setup with trend, pullback, and risk alignment. This is a rules assessment, not an AI-generated forecast.",
      reasons,
      riskFlags: riskFlags.length ? riskFlags : ["No major AI risk flags are present at this time."],
      suggestedAction,
    };
  }

  if (normalizedScore >= 60 && direction !== "WAIT") {
    const verdict: AiSignalVerdict = direction === "BUY" ? "Weak Buy" : "Weak Sell";
    return {
      source: "local-rules",
      verdict,
      confidenceScore: normalizedScore,
      summary:
        "The setup has a valid structure, but the local rules see mixed conviction and would prefer to monitor closely for confirmation before acting.",
      reasons,
      riskFlags: riskFlags.length ? riskFlags : ["No major AI risk flags are present at this time."],
      suggestedAction: "Monitor",
    };
  }

  return {
    source: "local-rules",
    verdict: "Wait / Monitor",
    confidenceScore: normalizedScore,
    summary:
      "The local rules are not comfortable with the current setup. The trade remains conservative until trend, pullback, and risk conditions are clearly aligned.",
    reasons,
    riskFlags: riskFlags.length ? riskFlags : ["Wait for a stronger confirmation signal before acting."],
    suggestedAction: "Wait",
  };
}
