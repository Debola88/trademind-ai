// Checks exported code against the real platform: the person pastes the trade
// list TradingView or MetaTrader produced, and this compares its entries with
// the entries the CorraTrade tester made on the same rules. Nothing here runs
// the exported code; the platform did, and that is what makes it evidence.

const HOUR_MS = 3_600_000;
/** "Date/Time", "Date and time", "Time", "Open time". */
const TIME_HEADER = /^(date\s*(\/|and)?\s*time|time|open time)$/i;

/** Splits one CSV line, honouring quotes. */
function splitLine(line, delimiter) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { cells.push(cell.trim()); cell = ""; }
    else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

/** "2025.03.04 14:00:00", "2025-03-04 14:00" and ISO strings, read as UTC. Anything else is null. */
export function parsePlatformTime(text) {
  const match = /^(\d{4})[-./](\d{2})[-./](\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(String(text).trim());
  if (!match) return null;
  const [, y, mo, d, h = "0", mi = "0", s = "0", zone] = match;
  let ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  if (zone && zone !== "Z") {
    const sign = zone[0] === "-" ? -1 : 1;
    const digits = zone.slice(1).replace(":", "");
    ms -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) * 60_000;
  }
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Entry times from a TradingView "List of trades" or MetaTrader deals/trades
 * export. Understands rows marked "Entry long/short" (TradingView) or
 * Direction "in" (MetaTrader). Returns what it could not read instead of guessing.
 */
export function parseTradeList(text) {
  const lines = String(text ?? "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return { entries: [], rowsRead: 0, problem: "Nothing to read. Paste the whole exported file, including its header row." };
  const first = lines[0];
  const delimiter = [";", "\t", ","].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  let headerAt = lines.findIndex((line) => splitLine(line, delimiter).some((cell) => TIME_HEADER.test(cell)));
  if (headerAt === -1) return { entries: [], rowsRead: 0, problem: "Could not find a Date/Time or Time column in the header row." };
  const header = splitLine(lines[headerAt], delimiter).map((cell) => cell.toLowerCase());
  const timeCol = header.findIndex((cell) => TIME_HEADER.test(cell));
  const typeCol = header.findIndex((cell) => /^(type|signal type)$/.test(cell));
  const dirCol = header.findIndex((cell) => /^direction$/.test(cell));
  if (typeCol === -1) return { entries: [], rowsRead: 0, problem: "Could not find a Type column (Entry long, Entry short, buy, sell)." };
  const entries = [];
  let rowsRead = 0;
  for (const line of lines.slice(headerAt + 1)) {
    const cells = splitLine(line, delimiter);
    const ms = parsePlatformTime(cells[timeCol] ?? "");
    const type = (cells[typeCol] ?? "").toLowerCase();
    if (ms === null || !type) continue;
    rowsRead += 1;
    const direction = /short|sell/.test(type) ? "SELL" : /long|buy/.test(type) ? "BUY" : null;
    const isEntry = dirCol !== -1 ? /^in$/i.test(cells[dirCol] ?? "") || /in\/out/i.test(cells[dirCol] ?? "") : /entry/.test(type);
    if (isEntry && direction) entries.push({ ms, direction });
  }
  if (entries.length === 0) {
    return { entries, rowsRead, problem: rowsRead === 0 ? "No rows with a readable date." : "Found rows but none marked as entries (TradingView: Entry long/short; MetaTrader: Direction in)." };
  }
  return { entries, rowsRead, problem: null };
}

/**
 * Compares the platform's entries with the tester's. Platforms show times in the
 * chart's own time zone, so the whole-hour shift that lines the two up best is
 * found and reported. Only tester trades inside the period the platform covers
 * are counted, since platforms keep less history.
 */
export function compareEntries(testerMs, platformMs, candleMs) {
  const platform = [...platformMs].sort((a, b) => a - b);
  if (platform.length === 0 || testerMs.length === 0) return null;
  let best = null;
  for (let offset = -14; offset <= 14; offset += 1) {
    const shifted = platform.map((ms) => ms - offset * HOUR_MS);
    const have = new Set(shifted);
    const lo = shifted[0];
    const hi = shifted[shifted.length - 1];
    const inRange = testerMs.filter((ms) => ms >= lo && ms <= hi);
    const exact = inRange.filter((ms) => have.has(ms)).length;
    if (!best || exact > best.exact || (exact === best.exact && Math.abs(offset) < Math.abs(best.offset))) best = { offset, shifted, inRange, exact };
  }
  const have = new Set(best.shifted);
  const near = best.inRange.filter((ms) => !have.has(ms) && (have.has(ms - candleMs) || have.has(ms + candleMs))).length;
  const matched = best.exact;
  const onlyTester = best.inRange.filter((ms) => !have.has(ms) && !have.has(ms - candleMs) && !have.has(ms + candleMs));
  const testerSet = new Set(best.inRange);
  const onlyPlatform = best.shifted.filter((ms) => !testerSet.has(ms) && !testerSet.has(ms - candleMs) && !testerSet.has(ms + candleMs));
  const denominator = Math.max(best.inRange.length, best.shifted.length);
  const share = denominator === 0 ? 0 : (matched + near) / denominator;
  const verdict = best.inRange.length === 0 ? "none" : share >= 0.9 ? "close" : share >= 0.6 ? "partial" : "different";
  return {
    offsetHours: best.offset,
    testerCount: best.inRange.length,
    platformCount: best.shifted.length,
    exact: matched,
    withinOneCandle: near,
    onlyTester: onlyTester.slice(0, 5),
    onlyPlatform: onlyPlatform.slice(0, 5),
    onlyTesterCount: onlyTester.length,
    onlyPlatformCount: onlyPlatform.length,
    share,
    verdict,
  };
}
