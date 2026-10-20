let tradeRows = [];
let candleRows = [];
let recordedQueries = [];

export function configureFakeDatabase({ trades = [], candles = [] } = {}) {
  tradeRows = trades.map((trade) => ({ ...trade }));
  candleRows = candles.map((candle) => ({ ...candle }));
  recordedQueries = [];
}

export function fakeDatabaseQueries() {
  return recordedQueries;
}

function queryResult(rows = [], rowCount = rows.length) {
  return { rows, rowCount };
}

async function runQuery(sql, values = []) {
  recordedQueries.push({ sql, values });
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) {
    return queryResult([], 0);
  }
  if (sql.includes("INSERT INTO paper_trades")) {
    return queryResult([{ id: "c7b12a14-d411-484c-87c4-c87476de3030" }], 1);
  }
  if (sql.includes("FROM market_candles")) {
    return queryResult(candleRows);
  }
  if (sql.includes("SELECT id FROM paper_trades")) {
    return queryResult(
      tradeRows.filter(
        (trade) =>
          trade.id === values[0] &&
          trade.session_id === values[1] &&
          trade.status === "OPEN",
      ),
    );
  }
  if (sql.includes("FROM paper_trades") && sql.includes("status = 'OPEN'")) {
    return queryResult(tradeRows.filter((trade) => trade.status === "OPEN"));
  }
  if (sql.includes("UPDATE paper_trades") && sql.includes("status = 'CLOSED'")) {
    const isCandleSettlement = sql.includes("closed_at = $3::timestamptz + interval '1 hour'");
    const id = isCandleSettlement ? values[3] : values[2];
    const trade = tradeRows.find((item) => item.id === id);
    if (trade) {
      trade.status = "CLOSED";
      if (isCandleSettlement) {
        const candleOpeningTime = new Date(values[2]);
        trade.current_price = String(values[0]);
        trade.close_price = String(values[0]);
        trade.pnl_usd = String(values[1]);
        trade.closed_at = new Date(candleOpeningTime.getTime() + 3_600_000);
        trade.last_candle_time = candleOpeningTime;
      } else {
        trade.current_price = String(values[0]);
        trade.close_price = String(values[0]);
        trade.pnl_usd = String(values[1]);
        trade.closed_at = new Date("2026-10-18T08:00:00.000Z");
      }
    }
    return queryResult([], trade ? 1 : 0);
  }
  if (sql.includes("UPDATE paper_trades") && sql.includes("last_candle_time")) {
    const trade = tradeRows.find((item) => item.id === values[3]);
    if (trade) {
      trade.current_price = String(values[0]);
      trade.pnl_usd = String(values[1]);
      trade.last_candle_time = new Date(values[2]);
    }
    return queryResult([], trade ? 1 : 0);
  }
  if (sql.includes("SELECT id, symbol, side, size_lots::text")) {
    return queryResult(tradeRows);
  }
  if (sql.includes("SELECT symbol, side, size_lots::text")) {
    return queryResult(tradeRows.filter((trade) => trade.id === values[0]));
  }
  return queryResult([], 0);
}

export function getPool() {
  return {
    query: runQuery,
    async connect() {
      return {
        query: runQuery,
        release() {},
      };
    },
  };
}
