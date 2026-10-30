import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

export type SignalLogRecord = {
  signalKey: string;
  symbol: "EUR/USD" | "GBP/USD" | "USD/JPY" | "AUD/USD";
  direction: "BUY" | "SELL";
  strategyName: string;
  entryTimeframe: "H1" | "H4";
  signalTime: string;
  expiresAt: string;
  entry: number;
  stop: number;
  target: number;
  ruleScore: number;
  ruleGrade: "A" | "B" | "C" | "D";
  setup: Record<string, unknown>;
};

export async function recordSignalLog(
  signal: SignalLogRecord,
  client: Pick<PoolClient, "query"> = getPool(),
) {
  await client.query(
    `INSERT INTO signal_log
      (signal_key, symbol, direction, strategy_name, entry_timeframe,
       signal_time, expires_at, entry_price, stop_price, target_price,
       rule_score, rule_grade, setup)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
     ON CONFLICT (signal_key) DO UPDATE SET
       rule_score = EXCLUDED.rule_score,
       rule_grade = EXCLUDED.rule_grade,
       setup = EXCLUDED.setup
     WHERE signal_log.result = 'PENDING'`,
    [
      signal.signalKey,
      signal.symbol,
      signal.direction,
      signal.strategyName,
      signal.entryTimeframe,
      signal.signalTime,
      signal.expiresAt,
      signal.entry,
      signal.stop,
      signal.target,
      signal.ruleScore,
      signal.ruleGrade,
      JSON.stringify(signal.setup),
    ],
  );
}

export async function updateSignalAiVerdict(
  signalKey: string,
  verdict: string,
) {
  const result = await getPool().query(
    `UPDATE signal_log
     SET ai_verdict = $2
     WHERE signal_key = $1`,
    [signalKey, verdict],
  );
  if (result.rowCount !== 1) {
    throw new Error("The signal must be logged before its AI verdict can be recorded.");
  }
}

type PendingSignalRow = {
  signal_key: string;
  symbol: string;
  direction: "BUY" | "SELL";
  entry_timeframe: "H1" | "H4";
  signal_time: Date;
  expires_at: Date;
  entry_price: string;
  stop_price: string;
  target_price: string;
};

type OutcomeCandle = {
  candle_time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
};

export function calculateSignalOutcomeR(options: {
  direction: "BUY" | "SELL";
  entry: number;
  stop: number;
  exit: number;
  costPips: number;
  symbol: string;
}) {
  const pip = options.symbol.endsWith("JPY") ? 0.01 : 0.0001;
  const riskDistance = Math.abs(options.entry - options.stop);
  if (
    !Number.isFinite(riskDistance) ||
    riskDistance <= 0 ||
    !Number.isFinite(options.exit) ||
    !Number.isFinite(options.costPips) ||
    options.costPips < 0
  ) {
    throw new Error("Signal outcome risk and costs must be valid finite values.");
  }
  const directionSign = options.direction === "BUY" ? 1 : -1;
  const grossR =
    (directionSign * (options.exit - options.entry)) / riskDistance;
  const costR = (options.costPips * pip) / riskDistance;
  return Number((grossR - costR).toFixed(6));
}

export async function resolvePendingSignalLogs(
  client: PoolClient,
  options: {
    now: Date;
    costPips: (symbol: string, entry: number) => number;
  },
) {
  const pending = await client.query<PendingSignalRow>(
    `SELECT signal_key, symbol, direction, entry_timeframe, signal_time,
            expires_at, entry_price::text, stop_price::text, target_price::text
     FROM signal_log
     WHERE result = 'PENDING'
     ORDER BY expires_at
     FOR UPDATE`,
  );
  let resolved = 0;

  for (const signal of pending.rows) {
    const timeframe = signal.entry_timeframe === "H4" ? "4h" : "1h";
    const duration = signal.entry_timeframe === "H4" ? "4 hours" : "1 hour";
    const candles = await client.query<OutcomeCandle>(
      `SELECT candle_time, open::text, high::text, low::text, close::text
       FROM market_candles
       WHERE symbol = $1 AND timeframe = $2 AND source = 'Tiingo'
         AND candle_time > $3
         AND candle_time + $4::interval <= $5
       ORDER BY candle_time`,
      [
        signal.symbol,
        timeframe,
        signal.signal_time,
        duration,
        options.now,
      ],
    );

    const entry = Number(signal.entry_price);
    const stop = Number(signal.stop_price);
    const target = Number(signal.target_price);
    const costPips = options.costPips(signal.symbol, entry);
    let result: "TARGET_HIT" | "STOP_HIT" | "EXPIRED" | null = null;
    let exit: number | null = null;
    let resolvedAt: Date | null = null;
    let lastClose = entry;
    let expiryCovered = false;

    for (const candle of candles.rows) {
      const candleCloseAt = new Date(
        candle.candle_time.getTime() +
          (signal.entry_timeframe === "H4" ? 4 : 1) * 60 * 60 * 1000,
      );
      if (candleCloseAt > signal.expires_at) {
        expiryCovered = true;
        break;
      }
      const open = Number(candle.open);
      const high = Number(candle.high);
      const low = Number(candle.low);
      lastClose = Number(candle.close);
      const stopHit =
        signal.direction === "BUY" ? low <= stop : high >= stop;
      const targetHit =
        signal.direction === "BUY" ? high >= target : low <= target;

      if (stopHit) {
        result = "STOP_HIT";
        exit =
          signal.direction === "BUY" ? Math.min(open, stop) : Math.max(open, stop);
        resolvedAt = candleCloseAt;
        break;
      }
      if (targetHit) {
        result = "TARGET_HIT";
        exit =
          signal.direction === "BUY"
            ? Math.max(open, target)
            : Math.min(open, target);
        resolvedAt = candleCloseAt;
        break;
      }
    }

    if (
      result === null &&
      options.now >= signal.expires_at &&
      expiryCovered
    ) {
      result = "EXPIRED";
      exit = lastClose;
      resolvedAt = signal.expires_at;
    }
    if (result === null || exit === null || resolvedAt === null) continue;

    const resultR = calculateSignalOutcomeR({
      direction: signal.direction,
      entry,
      stop,
      exit,
      costPips,
      symbol: signal.symbol,
    });
    const update = await client.query(
      `UPDATE signal_log
       SET result = $1, result_r = $2, resolved_at = $3
       WHERE signal_key = $4 AND result = 'PENDING'`,
      [result, resultR, resolvedAt, signal.signal_key],
    );
    resolved += update.rowCount ?? 0;
  }
  return resolved;
}

export function wilsonInterval(successes: number, total: number) {
  if (
    !Number.isInteger(successes) ||
    !Number.isInteger(total) ||
    total <= 0 ||
    successes < 0 ||
    successes > total
  ) {
    return null;
  }
  const z = 1.96;
  const proportion = successes / total;
  const denominator = 1 + (z * z) / total;
  const center =
    (proportion + (z * z) / (2 * total)) / denominator;
  const margin =
    (z *
      Math.sqrt(
        (proportion * (1 - proportion)) / total +
          (z * z) / (4 * total * total),
      )) /
    denominator;
  return {
    lowerPct: Math.round(Math.max(0, center - margin) * 100),
    upperPct: Math.round(Math.min(1, center + margin) * 100),
  };
}

export async function getSignalEvidence() {
  const result = await getPool().query<{
    group_type: "RULE" | "AI" | "AI_BASELINE";
    group_name: string;
    trades: string;
    target_hits: string;
    average_r: string | null;
  }>(
    `SELECT 'RULE' AS group_type, rule_grade AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE result <> 'PENDING'
     GROUP BY rule_grade
     UNION ALL
     SELECT 'RULE' AS group_type, 'All signals' AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE result <> 'PENDING'
     UNION ALL
     SELECT 'AI' AS group_type, 'All AI-reviewed' AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE result <> 'PENDING' AND ai_verdict IS NOT NULL
     UNION ALL
     SELECT 'AI_BASELINE' AS group_type, rule_grade AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE result <> 'PENDING' AND ai_verdict IS NOT NULL
     GROUP BY rule_grade
     UNION ALL
     SELECT 'AI' AS group_type, ai_verdict AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE result <> 'PENDING' AND ai_verdict IS NOT NULL
     GROUP BY ai_verdict`,
  );

  return result.rows.map((row) => {
    const trades = Number(row.trades);
    const targetHits = Number(row.target_hits);
    const interval = wilsonInterval(targetHits, trades);
    return {
      type: row.group_type,
      group: row.group_name,
      trades,
      targetHits,
      targetRatePct: trades === 0 ? null : Math.round((targetHits / trades) * 100),
      intervalLowerPct: interval?.lowerPct ?? null,
      intervalUpperPct: interval?.upperPct ?? null,
      averageR: row.average_r === null ? null : Number(row.average_r),
    };
  });
}
