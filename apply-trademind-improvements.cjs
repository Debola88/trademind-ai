const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(process.argv[2] || 'src/components/trademind-app.tsx');
if (!fs.existsSync(target)) {
  console.error(`Cannot find ${target}\nRun this script from your TradeMind AI project root, or pass the file path as an argument.`);
  process.exit(1);
}

let source = fs.readFileSync(target, 'utf8');
const original = source;
const applied = [];

function replaceOnce(text, pattern, replacement, label) {
  const matches = [...text.matchAll(pattern instanceof RegExp ? new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g') : new RegExp(pattern, 'g'))];
  if (matches.length !== 1) {
    throw new Error(`${label}: expected exactly one match, found ${matches.length}. No file was changed. Your local file may differ from the supplied version.`);
  }
  const regex = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  const result = text.replace(regex, replacement);
  applied.push(label);
  return result;
}

function replaceBlock(text, startMarker, endMarker, transform, label) {
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error(`${label}: start marker not found. No file was changed.`);
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`${label}: end marker not found. No file was changed.`);
  const block = text.slice(start, end);
  const updated = transform(block);
  return text.slice(0, start) + updated + text.slice(end);
}

try {
  // Add shared demo metadata, quote formatting, default order levels, and USD risk estimates.
  source = replaceOnce(
    source,
    /\nfunction money\(value: number\) \{/,
    `
const demoPairDetails: Record<string, { label: string; symbol: string }> = {
  "EUR/USD": { label: "Euro / US Dollar", symbol: "€" },
  "GBP/USD": { label: "British Pound / US Dollar", symbol: "£" },
  "USD/JPY": { label: "US Dollar / Japanese Yen", symbol: "¥" },
  "AUD/USD": { label: "Australian Dollar / US Dollar", symbol: "A$" },
};

function formatPrice(pair: string, value: number) {
  return value.toFixed(pair.endsWith("JPY") ? 3 : 5);
}

function getDemoOrderDefaults(pair: string, side: "BUY" | "SELL") {
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  const entry = Number(market.current);
  const stopDistance = pair === "USD/JPY" ? 0.3 : pair === "GBP/USD" ? 0.0025 : pair === "AUD/USD" ? 0.0015 : 0.002;
  const targetDistance = pair === "USD/JPY" ? 0.6 : pair === "GBP/USD" ? 0.005 : pair === "AUD/USD" ? 0.003 : 0.004;
  const stop = entry + (side === "BUY" ? -stopDistance : stopDistance);
  const target = entry + (side === "BUY" ? targetDistance : -targetDistance);

  return {
    entry: formatPrice(pair, entry),
    stop: formatPrice(pair, stop),
    target: formatPrice(pair, target),
  };
}

function estimateFxRiskUsd(pair: string, entry: number, level: number, lots: number) {
  const valueInQuoteCurrency = Math.abs(entry - level) * lots * 100000;
  // EUR/USD, GBP/USD and AUD/USD have USD as the quote currency.
  // USD/JPY risk is converted approximately from JPY to USD at the entry rate.
  return pair === "USD/JPY" ? valueInQuoteCurrency / entry : valueInQuoteCurrency;
}

function money(value: number) {`,
    'Add shared pair and order helpers'
  );

  // Correctly initialise order fields when a signal is accepted.
  source = replaceOnce(
    source,
    /  function acceptSignal\(signal: Signal\) \{[\s\S]*?\n  \}\n  function placePaperTrade\(\) \{/,
    `  function acceptSignal(signal: Signal) {
    if (signal.direction === "WAIT") {
      notify("This setup is waiting for confirmation and cannot be accepted yet.");
      return;
    }

    const defaults = getDemoOrderDefaults(signal.pair, signal.direction);
    setSelectedSignal(null);
    setTradePair(signal.pair);
    setTradeSide(signal.direction);
    setTradeEntry(defaults.entry);
    setTradeStop(defaults.stop);
    setTradeTarget(defaults.target);
    go("paper-trading");
    notify(
      signal.pair + " candidate loaded with illustrative order levels. No live quote was requested.",
    );
  }

  function placePaperTrade() {`,
    'Fix signal-to-order defaults'
  );

  // Replace the whole placement function so price precision and validation are consistent.
  source = replaceOnce(
    source,
    /  function placePaperTrade\(\) \{[\s\S]*?\n  \}\n\n  return \(\n    <div className="app-shell">/,
    `  function placePaperTrade() {
    const entry = Number(tradeEntry);
    const stop = Number(tradeStop);
    const target = Number(tradeTarget);
    const size = Number(tradeSize);

    if (
      ![entry, stop, target, size].every(Number.isFinite) ||
      entry <= 0 ||
      stop <= 0 ||
      target <= 0 ||
      size <= 0
    ) {
      notify("Enter valid positive order values.");
      return;
    }

    if (
      tradeSide === "BUY"
        ? !(stop < entry && target > entry)
        : !(stop > entry && target < entry)
    ) {
      notify(
        "Check the order levels: stop loss and take profit must be on the correct side of entry.",
      );
      return;
    }

    setPositions((current) => [
      {
        pair: tradePair,
        side: tradeSide === "BUY" ? "Long" : "Short",
        entry: formatPrice(tradePair, entry),
        current: formatPrice(tradePair, entry),
        stop: formatPrice(tradePair, stop),
        target: formatPrice(tradePair, target),
        pnl: 0,
      },
      ...current,
    ]);
    notify(
      "Simulated " + tradeSide + " order created for " + tradePair + ". No real order was sent.",
    );
  }

  return (
    <div className="app-shell">`,
    'Validate paper trades and format pair prices'
  );

  // Make the dashboard quote and intelligence panel follow the selected pair/signal.
  source = replaceBlock(source, 'function Dashboard({', 'function CandlestickChartView({', (block) => {
    block = replaceOnce(block, /\}\) \{\n  return \(\n    <div className="dashboard-stack">/, '}) {\n  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];\n  const marketSignal = signals.find((signal) => signal.pair === pair);\n  return (\n    <div className="dashboard-stack">', 'Add pair-aware dashboard state');
    block = replaceOnce(block, /<div className="pair-icon">€<\/div>/, '<div className="pair-icon">{demoPairDetails[pair]?.symbol ?? "¤"}</div>', 'Make pair icon dynamic');
    block = replaceOnce(block, /<span className="muted small">\s*Euro \/ US Dollar · illustrative quote\s*<\/span>/, '<span className="muted small">{demoPairDetails[pair]?.label ?? pair} · illustrative quote</span>', 'Make pair description dynamic');
    block = replaceOnce(block, /<strong>\s*\{pair === "EUR\/USD"[\s\S]*?<\/strong>/, '<strong>{market.current}</strong>', 'Use configured quote for selected pair');
    block = replaceOnce(block, /<span className="positive">\s*<ArrowUpRight size=\{14\} \/> \+0\.29%\s*<\/span>/, '<span className="muted small"><CircleHelp size={13} /> Demo quote</span>', 'Remove misleading hardcoded daily change');
    block = replaceOnce(block, /subtitle="EUR\/USD · Model interpretation"/, 'subtitle={`${pair} · Illustrative model interpretation`}', 'Make intelligence subtitle dynamic');
    block = replaceOnce(block, /<div className="bias-value">\s*<TrendingUp size=\{18\} \/> Bullish\s*<\/div>/, `<div className="bias-value">
                {marketSignal?.direction === "SELL" ? (
                  <><TrendingDown size={18} /> Bearish</>
                ) : marketSignal?.direction === "WAIT" ? (
                  <><Clock3 size={18} /> Await confirmation</>
                ) : (
                  <><TrendingUp size={18} /> Bullish</>
                )}
              </div>`, 'Make model bias follow selected pair');
    block = replaceOnce(block, /style=\{\{ "--progress": "72%" \} as CSSProperties\}/, 'style={{ "--progress": `${marketSignal?.probability ?? 0}%` } as CSSProperties}', 'Make probability ring dynamic');
    block = replaceOnce(block, /<strong>\s*72<span>%<\/span>\s*<\/strong>/, '<strong>{marketSignal?.probability ?? "—"}<span>%</span></strong>', 'Make displayed model estimate dynamic');
    block = replaceOnce(block, /<strong>Trending<\/strong>/, '<strong>{marketSignal?.regime ?? "Unavailable"}</strong>', 'Make market regime follow selected pair');
    block = replaceOnce(block, /<strong className="green">Positive<\/strong>/, '<strong className={marketSignal?.direction === "SELL" ? "red" : marketSignal?.direction === "WAIT" ? "amber" : "green"}>{marketSignal?.direction === "SELL" ? "Negative" : marketSignal?.direction === "WAIT" ? "Mixed" : "Positive"}</strong>', 'Make momentum description dynamic');
    block = replaceOnce(block, /<strong>Moderate<\/strong>/, '<strong>Not calculated</strong>', 'Remove uncomputed volatility claim');
    block = replaceOnce(block, /<strong className="amber">Moderate<\/strong>/, '<strong className="amber">Not connected</strong>', 'Remove unverified news-risk claim');
    block = replaceOnce(block, /<p>\s*Higher-timeframe structure is bullish with positive momentum\.\s*Price is approaching a resistance area; wait for confirmation\s*before considering a long setup\.\s*<\/p>/, '<p>{marketSignal?.note ?? "No illustrative signal is configured for this pair."}</p>', 'Use selected pair signal explanation');
    block = replaceOnce(block, /<strong>4\/5 passed<\/strong>/, '<strong>{marketSignal ? `${marketSignal.passed}/${marketSignal.total} passed` : "No signal"}</strong>', 'Make rule count dynamic');
    block = replaceOnce(block, /<span style=\{\{ width: "80%" \}\} \/>/, '<span style={{ width: `${marketSignal && marketSignal.total > 0 ? (marketSignal.passed / marketSignal.total) * 100 : 0}%` }} />', 'Make rule progress dynamic');
    block = replaceOnce(block, /One confirmation condition remains unresolved\./, 'Illustrative rule counts only; live rule evaluation is not connected.', 'Clarify rule evaluation is demo-only');
    return block;
  }, 'Update dashboard pair consistency');

  // The positive-change icon was only used beside the hardcoded +0.29% label we removed.
  source = replaceOnce(source, /  ArrowUpRight,\n/, '', 'Remove obsolete hardcoded-change icon import');

  // Clarify that the SVG uses synthetic shapes, not pair/timeframe-specific historical candles.
  source = replaceOnce(source, /aria-label=\{`Illustrative \$\{pair\} candlestick chart on \$\{timeframe\} timeframe`\}/, 'aria-label={`Synthetic illustrative candle shapes for ${pair} on ${timeframe}; not historical market data`}', 'Clarify chart accessibility label');
  source = replaceOnce(source, /RESISTANCE \{market\.resistance\}/, 'RESISTANCE · DEMO {market.resistance}', 'Mark chart resistance as illustrative');
  source = replaceOnce(source, /SUPPORT \{market\.support\}/, 'SUPPORT · DEMO {market.support}', 'Mark chart support as illustrative');
  source = replaceOnce(source, /ILLUSTRATIVE PRICE SERIES/, 'SYNTHETIC SHAPES · NO HISTORICAL DATA', 'Clarify chart overlay');

  // Clarify static technical indicators on the market-analysis page.
  source = replaceOnce(source, /<PanelTitle title="Trend structure" \/>/, '<PanelTitle title="Trend structure" subtitle="Illustrative classification · not computed from history" />', 'Label trend metrics as illustrative');
  source = replaceOnce(source, /<PanelTitle title="Momentum & volatility" \/>/, '<PanelTitle title="Momentum & volatility" subtitle="Sample indicators · not calculated from historical candles" />', 'Label indicator metrics as illustrative');

  // Correct pair/side changes so the order ticket always loads matching demo levels.
  source = replaceBlock(source, 'function PaperTrading({', 'function TradeHistory({', (block) => {
    block = replaceOnce(block, /\) \{\n  const risk =\n    Math\.abs\(Number\(entry\) - Number\(stop\)\) \* Number\(size \|\| 0\) \* 100000;\n  const reward =\n    Math\.abs\(Number\(target\) - Number\(entry\)\) \* Number\(size \|\| 0\) \* 100000;/, `) {
  function updateOrderDefaults(nextPair: string, nextSide: "BUY" | "SELL") {
    const defaults = getDemoOrderDefaults(nextPair, nextSide);
    setEntry(defaults.entry);
    setStop(defaults.stop);
    setTarget(defaults.target);
  }

  function handlePairChange(nextPair: string) {
    setPair(nextPair);
    updateOrderDefaults(nextPair, side);
  }

  function handleSideChange(nextSide: "BUY" | "SELL") {
    setSide(nextSide);
    updateOrderDefaults(pair, nextSide);
  }

  const entryValue = Number(entry);
  const stopValue = Number(stop);
  const targetValue = Number(target);
  const sizeValue = Number(size);
  const estimatesValid = [entryValue, stopValue, targetValue, sizeValue].every(Number.isFinite) && entryValue > 0 && stopValue > 0 && targetValue > 0 && sizeValue > 0;
  const risk = estimatesValid ? estimateFxRiskUsd(pair, entryValue, stopValue, sizeValue) : null;
  const reward = estimatesValid ? estimateFxRiskUsd(pair, entryValue, targetValue, sizeValue) : null;`, 'Make order estimates pair-aware');
    block = replaceOnce(block, /onClick=\{\(\) => setSide\("BUY"\)\}/, 'onClick={() => handleSideChange("BUY")}', 'Reset levels when switching to buy');
    block = replaceOnce(block, /onClick=\{\(\) => setSide\("SELL"\)\}/, 'onClick={() => handleSideChange("SELL")}', 'Reset levels when switching to sell');
    block = replaceOnce(block, /value=\{pair\}\n            onChange=\{\(e\) => setPair\(e\.target\.value\)\}/, 'value={pair}\n            onChange={(e) => handlePairChange(e.target.value)}', 'Reset order levels when pair changes');
    block = replaceOnce(block, /type="number"\n                step="0\.00001"\n                value=\{entry\}/, 'type="number"\n                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}\n                value={entry}', 'Set pair-specific entry step');
    block = replaceOnce(block, /type="number"\n                step="0\.00001"\n                value=\{stop\}/, 'type="number"\n                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}\n                value={stop}', 'Set pair-specific stop step');
    block = replaceOnce(block, /type="number"\n                step="0\.00001"\n                value=\{target\}/, 'type="number"\n                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}\n                value={target}', 'Set pair-specific target step');
    block = replaceOnce(block, /<strong className="red">\$\{risk\.toFixed\(2\)\}<\/strong>/, '<strong className="red">{risk === null ? "—" : `$${risk.toFixed(2)}`}</strong>', 'Avoid NaN risk estimates');
    block = replaceOnce(block, /<strong className="green">\$\{reward\.toFixed\(2\)\}<\/strong>/, '<strong className="green">{reward === null ? "—" : `$${reward.toFixed(2)}`}</strong>', 'Avoid NaN reward estimates');
    block = replaceOnce(block, /<strong>\{risk > 0 \? \(reward \/ risk\)\.toFixed\(2\) : "—"\} : 1<\/strong>/, '<strong>{risk !== null && reward !== null && risk > 0 ? (reward / risk).toFixed(2) : "—"} : 1</strong>', 'Guard reward/risk estimate');
    block = replaceOnce(block, /\*Simplified estimates for major FX pairs; not margin or pip-value\s*accurate across all instruments\./, '*Approximate demo estimates. USD/JPY converts JPY exposure at the entry rate; spreads, swaps, margin and slippage are excluded.', 'Explain risk estimate assumptions');
    return block;
  }, 'Improve paper trading ticket');

  // Trade history gets a real ALL / OPEN / CLOSED filter. This MVP has no close-trade action,
  // so CLOSED is correctly empty instead of inventing completed trades.
  source = replaceBlock(source, 'function TradeHistory({ positions }: { positions: Position[] }) {', 'function SettingsPage(', (block) => {
    block = replaceOnce(block, /  const \[filter, setFilter\] = useState\("ALL"\);\n  return \(/, '  const [filter, setFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");\n  const visiblePositions = filter === "CLOSED" ? [] : positions;\n  return (', 'Create typed trade-history filter');
    block = replaceOnce(block, /action=\{\s*<button[\s\S]*?\{filter === "ALL" \? "All records" : "Open only"\}\s*<\/button>\s*\}/, `action={
            <div className="filter-pills" aria-label="Trade history filter">
              {(["ALL", "OPEN", "CLOSED"] as const).map((value) => (
                <button
                  key={value}
                  className={filter === value ? "selected" : ""}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {value === "ALL" ? "All" : value === "OPEN" ? "Open" : "Closed"}
                </button>
              ))}
            </div>
          }`, 'Add clear all/open/closed filter controls');
    block = replaceOnce(block, /\{positions\.length \? \(\s*<PositionsTable\s*positions=\{filter === "OPEN" \? positions : positions\}\s*\/?>\s*\) : \(\s*<div className="empty-state">\s*<BookOpen size=\{24\} \/>\s*<strong>No trade records yet<\/strong>\s*<span>Your simulated trade activity will appear here\.<\/span>\s*<\/div>\s*\)\}/, `{visiblePositions.length ? (
          <PositionsTable positions={visiblePositions} />
        ) : (
          <div className="empty-state">
            {filter === "CLOSED" ? <CheckCircle2 size={24} /> : <BookOpen size={24} />}
            <strong>{filter === "CLOSED" ? "No closed trades yet" : "No trade records yet"}</strong>
            <span>{filter === "CLOSED" ? "This demo does not have a close-trade action yet, so no completed trades are recorded." : "Your simulated open positions will appear here."}</span>
          </div>
        )}`, 'Show filtered trade-history results');
    return block;
  }, 'Fix trade history filtering');

  if (source === original || applied.length < 20) {
    throw new Error(`Only ${applied.length} edits were applied; expected the complete patch. No file was changed.`);
  }

  const backup = `${target}.before-trademind-fixes.bak`;
  if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  fs.writeFileSync(target, source, 'utf8');
  console.log(`Applied ${applied.length} changes to ${target}`);
  console.log(`Backup saved as ${backup}`);
  for (const label of applied) console.log(`  ✓ ${label}`);
  console.log('\nNext run: npm run lint && npx tsc --noEmit && npm run build');
} catch (error) {
  console.error(`\nPatch stopped safely: ${error.message}`);
  console.error('The target file was not overwritten.');
  process.exit(1);
}
