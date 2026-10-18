let trades = [];

function copyTrade(trade) {
  return { ...trade };
}

export function resetPaperTradeStore() {
  trades = [];
}

export function paperTradeRows() {
  return trades.map(copyTrade);
}

export async function listPaperTrades(sessionId) {
  return trades
    .filter((trade) => trade.session_id === sessionId)
    .sort((left, right) => right.opened_at - left.opened_at)
    .map(copyTrade);
}

export async function createPaperTrade(sessionId, input) {
  const trade = {
    id: "8ae2d40d-14a7-4dd7-9d04-9cb5429ad649",
    session_id: sessionId,
    symbol: input.symbol,
    side: input.side,
    size_lots: String(input.sizeLots),
    entry_price: String(input.entry),
    stop_price: String(input.stop),
    target_price: String(input.target),
    current_price: String(input.entry),
    pnl_usd: "0",
    status: "OPEN",
    opened_at: new Date("2026-10-18T07:00:00.000Z"),
    closed_at: null,
    journal: "",
  };
  trades.push(trade);
}

export async function closePaperTrade(sessionId, id) {
  const trade = trades.find(
    (item) => item.id === id && item.session_id === sessionId && item.status === "OPEN",
  );
  if (!trade) return false;
  trade.status = "CLOSED";
  trade.closed_at = new Date("2026-10-18T08:00:00.000Z");
  return true;
}

export async function updatePaperTradeJournal(sessionId, id, journal) {
  const trade = trades.find((item) => item.id === id && item.session_id === sessionId);
  if (!trade) return false;
  trade.journal = journal;
  return true;
}

export async function syncForwardTestTrades() {
  return {
    settledTrades: 0,
    newTrades: 0,
    openTradesCount: trades.filter((t) => t.status === "OPEN").length,
    totalForwardTrades: trades.length,
    details: [],
  };
}
