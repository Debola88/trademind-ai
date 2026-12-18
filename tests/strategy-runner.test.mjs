import assert from "node:assert/strict";
import test from "node:test";
import { runDeployments, usesDailySeries } from "../apps/api/src/lib/strategy-runner/run.ts";
import { hashDefinition } from "../apps/api/src/lib/tester-store.ts";
import { evaluateLatestSignal, planPaperEntry, walkOpenTrade } from "../packages/shared/src/strategy-runner/live.mjs";
import { compileStrategy } from "../packages/shared/src/strategy-dsl/interpreter.mjs";
import { requireInstrument } from "../packages/shared/src/instruments/registry.mjs";

const HOUR = 3_600_000;
const START = Date.parse("2026-11-23T00:00:00Z"); // Monday

function candles(count, { price = 1.1, range = 0.0005, last } = {}) {
  const list = Array.from({ length: count }, (_, index) => ({
    time: new Date(START + index * HOUR).toISOString(),
    open: price,
    high: price + range,
    low: price - range,
    close: price,
  }));
  if (last) Object.assign(list[list.length - 1], last);
  return list;
}

const definition = {
  meta: { name: "Always long" },
  entryTimeframe: "H1",
  series: { close: { type: "price", field: "close" } },
  entry: { long: { op: ">", left: "close", right: 0 } },
  stop: { type: "pips", pips: 20 },
  target: { type: "rr", r: 2 },
};

/** A tiny in-memory stand-in for the tables the runner touches. */
function fakeDatabase({ mode = "paper", status = "active" } = {}) {
  const state = { signals: [], trades: [], lastRun: null };
  const deployment = {
    id: "dep-1", status, broker_connection_id: null, user_id: "user-1", version_id: "ver-1", name: "Always long", instruments: ["EUR/USD"],
    mode, paper_starting_balance: "10000", definition, definition_hash: hashDefinition(definition),
  };
  const db = {
    state,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.includes("FROM strategy_deployments AS d")) return { rows: [deployment] };
      if (text.startsWith("INSERT INTO strategy_signals")) {
        const key = `${params[0]}|${params[3]}|${new Date(params[6]).toISOString()}`;
        if (state.signals.some((signal) => signal.key === key)) return { rows: [] };
        const signal = { id: `sig-${state.signals.length + 1}`, key, status: params[11], reason: params[12], direction: params[4] };
        state.signals.push(signal);
        return { rows: [{ id: signal.id }] };
      }
      if (text.startsWith("UPDATE strategy_signals SET status = 'SKIPPED'")) {
        Object.assign(state.signals.find((s) => s.id === params[0]), { status: "SKIPPED", reason: params[1] });
        return { rows: [] };
      }
      if (text.startsWith("UPDATE strategy_signals SET status = 'FILLED'")) {
        Object.assign(state.signals.find((s) => s.id === params[0]), { status: "FILLED", tradeId: params[1] });
        return { rows: [] };
      }
      if (text.startsWith("SELECT id, direction, stop_loss::text")) return { rows: [] };
      if (text.startsWith("SELECT id, side, size_lots")) {
        return { rows: state.trades.filter((trade) => trade.status === "OPEN").map((trade) => ({ ...trade })) };
      }
      if (text.includes("COUNT(*)::text AS count FROM paper_trades WHERE deployment_id = $1 AND symbol = $2 AND status = 'OPEN'")) {
        return { rows: [{ count: String(state.trades.filter((trade) => trade.status === "OPEN").length) }] };
      }
      if (text.includes("pnl_usd < 0")) return { rows: [{ count: "0" }] };
      if (text.includes("SUM(pnl_usd)::text AS net")) {
        const net = state.trades.filter((trade) => trade.status === "CLOSED").reduce((sum, trade) => sum + trade.pnl, 0);
        return { rows: [{ net: String(net) }] };
      }
      if (text.startsWith("INSERT INTO paper_trades")) {
        const trade = {
          id: `trade-${state.trades.length + 1}`, status: "OPEN", side: params[2], size_lots: String(params[3]),
          entry_price: String(params[4]), stop_price: String(params[5]), target_price: params[6] === null ? null : String(params[6]),
          opened_at: params[7], last_candle_time: new Date(params[8]), commission_usd: String(params[13]), version_id: params[12],
          risk: params[14], pnl: params[15],
        };
        state.trades.push(trade);
        return { rows: [{ id: trade.id }] };
      }
      if (text.startsWith("UPDATE paper_trades SET status = 'CLOSED'")) {
        Object.assign(state.trades.find((trade) => trade.id === params[0]), {
          status: "CLOSED", closePrice: params[1], pnl: params[2], financing: params[3], exitReason: params[4], last_candle_time: new Date(params[6]),
        });
        return { rows: [] };
      }
      if (text.startsWith("UPDATE paper_trades SET current_price")) {
        Object.assign(state.trades.find((trade) => trade.id === params[0]), { current: params[1], pnl: params[2], last_candle_time: new Date(params[4]) });
        return { rows: [] };
      }
      if (text.startsWith("INSERT INTO strategy_market_checks")) {
        state.checks = { ...(state.checks ?? {}), [params[1]]: { direction: params[4], blockedBy: params[8], rules: JSON.parse(params[9]) } };
        return { rows: [] };
      }
      if (text.startsWith("UPDATE strategy_deployments SET last_run_at")) {
        state.lastRun = params[1];
        return { rows: [] };
      }
      throw new Error(`Unexpected query in test: ${text.slice(0, 80)}`);
    },
  };
  return db;
}

const notifications = [];

function deps(entryCandles, quoteAt) {
  return {
    loadCandles: async (_symbol, timeframe) => (timeframe === "1day" ? [] : entryCandles),
    getQuote: async () => ({ bid: 1.09995, ask: 1.10005, quoteTimestamp: quoteAt.toISOString() }),
    getRates: async () => ({}),
    notify: async (userId, input) => {
      notifications.push({ userId, ...input });
    },
    execution: {
      onSignal: async () => ({ status: "NEW", reason: "Waiting for your approval." }),
      close: async () => ({ ok: true }),
    },
  };
}

// 60 hourly candles: the last starts Wednesday 11:00 UTC and closes at 12:00.
const firstNow = new Date(START + 60 * HOUR + 30_000);

test("signals mode records the newest candle's signal once and trades nothing", async () => {
  const db = fakeDatabase({ mode: "signals" });
  const list = candles(60);
  const summary = await runDeployments({ db, now: firstNow, deps: deps(list, firstNow) });
  assert.equal(summary.signals, 1);
  assert.equal(db.state.signals[0].status, "NEW");
  assert.equal(db.state.trades.length, 0);
  // Each market's latest check is saved for Technical Signals: here, a setup.
  assert.equal(db.state.checks["EUR/USD"].direction, "BUY");
  assert.equal(db.state.checks["EUR/USD"].blockedBy, null);

  // A retried or overlapping run for the same candle does nothing more.
  const again = await runDeployments({ db, now: firstNow, deps: deps(list, firstNow) });
  assert.equal(again.signals, 0);
  assert.equal(db.state.signals.length, 1);
});

test("paper mode fills at the live price with costs, sized to the strategy's risk", async () => {
  const db = fakeDatabase();
  const summary = await runDeployments({ db, now: firstNow, deps: deps(candles(60), firstNow) });
  assert.equal(summary.tradesOpened, 1);
  const trade = db.state.trades[0];
  // Mid 1.1 plus 1 point of quoted spread and 2 x 0.2 points of slippage.
  assert.ok(Math.abs(Number(trade.entry_price) - 1.10014) < 1e-9);
  assert.equal(trade.stop_price, String(1.1 - 0.002));
  // (21.4 points x $10 + $7 commission) per lot against $100 of risk -> 0.45 lots.
  assert.equal(trade.size_lots, "0.45");
  assert.equal(db.state.signals[0].status, "FILLED");
  const sent = notifications.find((item) => item.dedupeKey === `signal:${db.state.signals[0].id}` && item.body.startsWith("A paper trade"));
  assert.ok(sent, "the user is told about the signal and the trade");
  assert.equal(sent.email.template, "signal-alert");
});

test("an open paper trade is closed by the stop on a later candle, using the backtest's rules", async () => {
  const db = fakeDatabase();
  await runDeployments({ db, now: firstNow, deps: deps(candles(60), firstNow) });

  // One more candle (Wed 12:00-13:00) that trades down through the stop.
  const later = candles(61, { last: { low: 1.097, close: 1.0975 } });
  const secondNow = new Date(START + 61 * HOUR + 30_000);
  const summary = await runDeployments({ db, now: secondNow, deps: deps(later, secondNow) });
  assert.equal(summary.tradesClosed, 1);
  const closed = db.state.trades[0];
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.exitReason, "Stop");
  assert.equal(closed.closePrice, 1.1 - 0.002);
  assert.ok(closed.pnl < 0 && closed.pnl >= -100 - 1e-6, `loss ${closed.pnl} should be about the $100 risked`);
});

test("a paused strategy keeps managing its open trade but opens nothing new", async () => {
  const db = fakeDatabase();
  await runDeployments({ db, now: firstNow, deps: deps(candles(60), firstNow) });
  const paused = fakeDatabase({ status: "paused" });
  paused.state.trades.push(...db.state.trades);
  const later = candles(61, { last: { low: 1.097, close: 1.0975 } });
  const secondNow = new Date(START + 61 * HOUR + 30_000);
  const summary = await runDeployments({ db: paused, now: secondNow, deps: deps(later, secondNow) });
  assert.equal(summary.tradesClosed, 1);
  assert.equal(summary.signals, 0);
  assert.equal(paused.state.signals.length, 0);
});

test("a signal on a candle that closed long ago is recorded but not traded", async () => {
  const db = fakeDatabase();
  const lateNow = new Date(START + 60 * HOUR + 2 * HOUR);
  const summary = await runDeployments({ db, now: lateNow, deps: deps(candles(60), lateNow) });
  assert.equal(summary.tradesOpened, 0);
  assert.equal(db.state.signals[0].status, "SKIPPED");
  assert.match(db.state.signals[0].reason, /more than one candle ago/);
});

test("an out-of-date quote skips the fill with a reason", async () => {
  const db = fakeDatabase();
  const staleQuote = new Date(firstNow.getTime() - 60 * 60_000);
  await runDeployments({ db, now: firstNow, deps: deps(candles(60), staleQuote) });
  assert.equal(db.state.trades.length, 0);
  assert.equal(db.state.signals[0].status, "SKIPPED");
  assert.match(db.state.signals[0].reason, /out of date/);
});

// ---------------------------------------------------------------- pure parts

test("the live evaluator agrees with the backtest on which candle is the newest closed one", () => {
  const compiled = compileStrategy(definition);
  const prepared = compiled.prepare({ entryCandles: candles(60), pipSize: 0.0001 });
  const justBefore = evaluateLatestSignal({ prepared, entryMs: compiled.entryMs, nowMs: START + 60 * HOUR - 1 });
  assert.equal(justBefore.index, 58); // the 59th candle had not closed yet
  const after = evaluateLatestSignal({ prepared, entryMs: compiled.entryMs, nowMs: START + 60 * HOUR });
  assert.equal(after.index, 59);
  assert.equal(after.fresh, true);
});

test("a paper entry is refused when price has run past the stop or reward is too small", () => {
  const instrument = requireInstrument("EUR/USD");
  const signal = { direction: "BUY", stopLoss: 1.1, takeProfit: 1.12 };
  const past = planPaperEntry({ instrument, signal, quote: { bid: 1.0995, ask: 1.0996 }, balance: 10_000, riskPercent: 1 });
  assert.equal(past.ok, false);
  const thin = planPaperEntry({ instrument, signal: { direction: "BUY", stopLoss: 1.09, takeProfit: 1.105 }, quote: { bid: 1.1, ask: 1.1001 }, balance: 10_000, riskPercent: 1, minRewardRisk: 1.5 });
  assert.equal(thin.ok, false);
  assert.match(thin.reason, /below the strategy's 1.5R minimum/);
});

test("walking a trade honours time stops counted from the fill candle", () => {
  const compiled = compileStrategy({ ...definition, target: { type: "none" }, timeStopCandles: 3 });
  const prepared = compiled.prepare({ entryCandles: candles(30), pipSize: 0.0001 });
  const walked = walkOpenTrade({
    trade: { direction: "BUY", stopLoss: 1.09, takeProfit: null },
    prepared,
    instrument: requireInstrument("EUR/USD"),
    entryMs: compiled.entryMs,
    entryIndex: 20,
    fromIndex: 19,
    toIndex: 29,
  });
  assert.equal(walked.closed?.reason, "Time stop");
  assert.equal(walked.closed?.index, 22);
});

test("a strategy that reads a daily trend does not trade when the daily prices have stopped updating", async () => {
  const dailyDefinition = {
    ...definition,
    series: { close: { type: "price", field: "close" }, trend: { type: "sma", period: 3, timeframe: "D1" } },
  };
  assert.equal(usesDailySeries(dailyDefinition, "H1"), true);
  assert.equal(usesDailySeries(definition, "H1"), false);
  assert.equal(usesDailySeries(definition, "D1"), true);

  const day = 86_400_000;
  const stale = Array.from({ length: 30 }, (_, i) => ({ time: new Date(START - (40 - i) * day).toISOString(), open: 1.1, high: 1.11, low: 1.09, close: 1.1 }));
  const fresh = Array.from({ length: 30 }, (_, i) => ({ time: new Date(START + 2 * day - (29 - i) * day).toISOString(), open: 1.1, high: 1.11, low: 1.09, close: 1.1 }));
  const run = async (dailyCandles) => {
    const db = fakeDatabase();
    Object.assign(db, {});
    const withDaily = deps(candles(60), firstNow);
    withDaily.loadCandles = async (_symbol, timeframe) => (timeframe === "1day" ? dailyCandles : candles(60));
    // The fake database serves the plain definition; swap in the daily one.
    const original = db.query.bind(db);
    db.query = async (sql, params) => {
      const result = await original(sql, params);
      if (sql.includes("FROM strategy_deployments AS d")) {
        return { rows: [{ ...result.rows[0], definition: dailyDefinition, definition_hash: hashDefinition(dailyDefinition) }] };
      }
      return result;
    };
    const summary = await runDeployments({ db, now: firstNow, deps: withDaily });
    return { db, summary };
  };
  const old = await run(stale);
  assert.equal(old.db.state.trades.length, 0, "no trade on a stale daily trend");
  if (old.db.state.signals.length > 0) {
    assert.equal(old.db.state.signals[0].status, "SKIPPED");
    assert.match(old.db.state.signals[0].reason, /daily prices for EUR\/USD stop on/);
  }
  const current = await run(fresh);
  assert.ok(!current.db.state.signals.some((signal) => /daily prices/.test(signal.reason ?? "")), "current daily prices are not flagged");
});
