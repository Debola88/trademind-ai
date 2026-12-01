import type { PoolClient } from "pg";
import {
  evaluateGoLiveGate,
  type GoLiveGate,
} from "@trademind/shared/strategy-validation";
import { TREND_PULLBACK_STRATEGY_VERSION } from "@trademind/shared/strategy/trend-pullback";
import { candleSource, getPool } from "./market-data-store";

export type SignalLogRecord = {
  signalKey: string;
  symbol: "EUR/USD" | "GBP/USD" | "USD/JPY" | "AUD/USD";
  direction: "BUY" | "SELL";
  strategyName: string;
  strategyVersion: string;
  entryTimeframe: "H1" | "H4";
  signalTime: string;
  expiresAt: string;
  entry: number;
  entryMin: number;
  entryMax: number;
  stop: number;
  target: number;
  ruleScore: number;
  ruleGrade: "A" | "B" | "C" | "D";
  setup: Record<string, unknown>;
};

/**
 * Records a server-generated signal. The log is append-only: once a signal key
 * exists its levels and score are never rewritten, so results cannot be edited
 * after the fact. Returns true when a new row was inserted.
 */
export async function recordSignalLog(
  signal: SignalLogRecord,
  client: Pick<PoolClient, "query"> = getPool(),
) {
  if (
    !(signal.entryMin > 0) ||
    !(signal.entryMax >= signal.entryMin) ||
    !signal.strategyVersion
  ) {
    throw new Error("Signal entry zone and strategy version are required.");
  }
  const result = await client.query(
    `INSERT INTO signal_log
      (signal_key, symbol, direction, strategy_name, strategy_version,
       entry_timeframe, signal_time, expires_at, entry_price, entry_min,
       entry_max, stop_price, target_price, rule_score, rule_grade, setup,
       origin)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16::jsonb, 'server')
     ON CONFLICT (signal_key) DO NOTHING`,
    [
      signal.signalKey,
      signal.symbol,
      signal.direction,
      signal.strategyName,
      signal.strategyVersion,
      signal.entryTimeframe,
      signal.signalTime,
      signal.expiresAt,
      signal.entry,
      signal.entryMin,
      signal.entryMax,
      signal.stop,
      signal.target,
      signal.ruleScore,
      signal.ruleGrade,
      JSON.stringify(signal.setup),
    ],
  );
  return (result.rowCount ?? 0) === 1;
}

/**
 * Attaches the AI explainer's verdict to a logged signal. Returns false when the
 * server has not logged that signal (for example a strategy the forward test
 * does not track), so callers can skip it without failing the analysis.
 */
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
  return result.rowCount === 1;
}

type PendingSignalRow = {
  signal_key: string;
  symbol: string;
  direction: "BUY" | "SELL";
  entry_timeframe: "H1" | "H4";
  signal_time: Date;
  expires_at: Date;
  entry_price: string;
  entry_min?: string | null;
  entry_max?: string | null;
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

// Safety cap so a filled trade that never reaches its stop or target cannot
// stay pending forever. The backtest has no time exit, so keep this long
// enough that it rarely triggers.
export const MAX_SIGNAL_TRADE_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

type SignalResolution = {
  result: "TARGET_HIT" | "STOP_HIT" | "EXPIRED" | "NOT_FILLED";
  resultR: number | null;
  resolvedAt: Date;
  fill: { price: number; time: Date } | null;
};

/**
 * Scores one signal against the candles that followed it.
 *
 * A signal only becomes a trade when a later candle trades through its entry
 * zone before the plan expires. The fill is the candle open when the open is
 * inside the zone, otherwise the zone edge that price reached. On the fill
 * candle a target only counts when the fill happened at the open, because the
 * order of moves inside the candle is unknown; a stop always counts (the
 * conservative choice, matching the backtest's stop-first rule).
 *
 * `expires_at` is only the entry window. Once filled, the trade runs until its
 * stop or target, like the backtest, with a safety cap of
 * MAX_SIGNAL_TRADE_HOLD_MS after which it closes at the last candle close.
 */
export function resolveSignalOutcome(
  signal: PendingSignalRow,
  candles: OutcomeCandle[],
  options: { now: Date; costPips: number },
): SignalResolution | null {
  const entryPrice = Number(signal.entry_price);
  const zoneMin = Number(signal.entry_min ?? entryPrice);
  const zoneMax = Number(signal.entry_max ?? entryPrice);
  const stop = Number(signal.stop_price);
  const target = Number(signal.target_price);
  const durationMs = (signal.entry_timeframe === "H4" ? 4 : 1) * 60 * 60 * 1000;
  const isBuy = signal.direction === "BUY";

  let fill: { price: number; time: Date } | null = null;
  let lastClose = Number.NaN;

  const finish = (
    result: "TARGET_HIT" | "STOP_HIT" | "EXPIRED",
    filled: { price: number; time: Date },
    exit: number,
    resolvedAt: Date,
  ): SignalResolution => ({
    result,
    resultR: calculateSignalOutcomeR({
      direction: signal.direction,
      entry: filled.price,
      stop,
      exit,
      costPips: options.costPips,
      symbol: signal.symbol,
    }),
    resolvedAt,
    fill: filled,
  });

  for (const candle of candles) {
    const candleCloseAt = new Date(candle.candle_time.getTime() + durationMs);

    if (!fill && candleCloseAt > signal.expires_at) {
      // The entry window has fully passed without price reaching the zone.
      if (options.now < signal.expires_at) return null;
      return {
        result: "NOT_FILLED",
        resultR: null,
        resolvedAt: signal.expires_at,
        fill: null,
      };
    }
    if (fill) {
      const holdDeadline = new Date(fill.time.getTime() + MAX_SIGNAL_TRADE_HOLD_MS);
      if (candleCloseAt > holdDeadline) {
        if (options.now < holdDeadline) return null;
        return finish("EXPIRED", fill, lastClose, holdDeadline);
      }
    }

    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    let fillCandle = false;
    let filledAtOpen = false;

    if (!fill) {
      if (high < zoneMin || low > zoneMax) continue;
      filledAtOpen = open >= zoneMin && open <= zoneMax;
      fill = {
        price: Math.min(Math.max(open, zoneMin), zoneMax),
        time: candle.candle_time,
      };
      fillCandle = true;
    }
    lastClose = Number(candle.close);

    const stopHit = isBuy ? low <= stop : high >= stop;
    const targetHit =
      (!fillCandle || filledAtOpen) && (isBuy ? high >= target : low <= target);

    if (stopHit) {
      const exit = fillCandle
        ? stop
        : isBuy
          ? Math.min(open, stop)
          : Math.max(open, stop);
      return finish("STOP_HIT", fill, exit, candleCloseAt);
    }
    if (targetHit) {
      const exit = fillCandle
        ? target
        : isBuy
          ? Math.max(open, target)
          : Math.min(open, target);
      return finish("TARGET_HIT", fill, exit, candleCloseAt);
    }
  }

  // Not enough candles yet: either the entry window or the open trade is
  // still running.
  return null;
}

export async function resolvePendingSignalLogs(
  client: Pick<PoolClient, "query">,
  options: {
    now: Date;
    costPips: (symbol: string, entry: number) => number;
  },
) {
  const pending = await client.query<PendingSignalRow>(
    `SELECT signal_key, symbol, direction, entry_timeframe, signal_time,
            expires_at, entry_price::text, entry_min::text, entry_max::text,
            stop_price::text, target_price::text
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
       WHERE symbol = $1 AND timeframe = $2 AND source = $6
         AND candle_time > $3
         AND candle_time + $4::interval <= $5
       ORDER BY candle_time`,
      [
        signal.symbol,
        timeframe,
        signal.signal_time,
        duration,
        options.now,
        candleSource(signal.symbol),
      ],
    );

    const outcome = resolveSignalOutcome(signal, candles.rows, {
      now: options.now,
      costPips: options.costPips(signal.symbol, Number(signal.entry_price)),
    });
    if (!outcome) continue;

    const update = await client.query(
      `UPDATE signal_log
       SET result = $1, result_r = $2, resolved_at = $3,
           fill_status = $5, filled_at = $6, fill_price = $7
       WHERE signal_key = $4 AND result = 'PENDING'`,
      [
        outcome.result,
        outcome.resultR,
        outcome.resolvedAt,
        signal.signal_key,
        outcome.fill ? "FILLED" : "NOT_FILLED",
        outcome.fill?.time ?? null,
        outcome.fill?.price ?? null,
      ],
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
     WHERE origin = 'server' AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED')
     GROUP BY rule_grade
     UNION ALL
     SELECT 'RULE' AS group_type, 'All signals' AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE origin = 'server' AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED')
     UNION ALL
     SELECT 'AI' AS group_type, 'All AI-reviewed' AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE origin = 'server' AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED') AND ai_verdict IS NOT NULL
     UNION ALL
     SELECT 'AI_BASELINE' AS group_type, rule_grade AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE origin = 'server' AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED') AND ai_verdict IS NOT NULL
     GROUP BY rule_grade
     UNION ALL
     SELECT 'AI' AS group_type, ai_verdict AS group_name,
            COUNT(*)::text AS trades,
            COUNT(*) FILTER (WHERE result = 'TARGET_HIT')::text AS target_hits,
            AVG(result_r)::text AS average_r
     FROM signal_log
     WHERE origin = 'server' AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED') AND ai_verdict IS NOT NULL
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

export type LiveGoLiveStatus = {
  strategyName: string;
  strategyVersion: string;
  gate: GoLiveGate;
  notFilledCount: number;
};

/**
 * Applies the go-live gate to the live forward-test log for the current
 * Trend Pullback version. Only filled, server-generated signals count, and
 * results from older rule versions are never mixed in.
 */
export async function getLiveGoLiveStatus(
  client: Pick<PoolClient, "query"> = getPool(),
): Promise<LiveGoLiveStatus> {
  const result = await client.query<{ result: string; result_r: string | null }>(
    `SELECT result, result_r::text
     FROM signal_log
     WHERE origin = 'server'
       AND strategy_name = 'Trend Pullback'
       AND strategy_version = $1
       AND result IN ('TARGET_HIT', 'STOP_HIT', 'EXPIRED', 'NOT_FILLED')
     ORDER BY resolved_at`,
    [TREND_PULLBACK_STRATEGY_VERSION],
  );
  const rValues = result.rows
    .filter((row) => row.result !== "NOT_FILLED" && row.result_r !== null)
    .map((row) => Number(row.result_r));
  return {
    strategyName: "Trend Pullback",
    strategyVersion: TREND_PULLBACK_STRATEGY_VERSION,
    gate: evaluateGoLiveGate(rValues),
    notFilledCount: result.rows.filter((row) => row.result === "NOT_FILLED").length,
  };
}
