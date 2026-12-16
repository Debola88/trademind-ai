// Every market CorraTrade can test, signal and trade, defined once.
//
// A strategy definition never names a market; the instrument is chosen when a
// strategy is tested or deployed. Everything that differs between markets is
// read from here: price precision, the size of one point, what one lot is,
// trading hours, typical costs, overnight financing and leverage limits.
//
// Terms used throughout:
//   point    the smallest price step strategies and costs are measured in
//            (`pipSize`): 0.0001 for EUR/USD, 0.01 for USD/JPY and gold,
//            1 for stock indices. Stops "in pips" and "in points" are the same
//            setting; FX traders call it pips, CFD traders points.
//   lot      the trade size unit; `contractSize` units of the underlying
//            (100,000 currency units, 100 oz of gold, 1 index unit, 1 share).
//   quote    the currency P&L is made in before conversion to the account
//            currency (EUR for GER40, GBP for UK100, USD for most others).
//
// Costs and financing are realistic defaults for backtests, not any broker's
// actual prices. Brokers differ; live trading uses the broker's own figures.

/** Sessions use ISO weekdays: 1 = Monday ... 7 = Sunday, in the market's own time zone. */
const NY = "America/New_York";

// Around-the-clock FX: Sunday 17:00 to Friday 17:00 New York time.
const FX_HOURS = Object.freeze({
  tz: NY,
  sessions: [
    { days: [7], open: "17:00", close: "24:00" },
    { days: [1, 2, 3, 4], open: "00:00", close: "24:00" },
    { days: [5], open: "00:00", close: "17:00" },
  ],
});

// CFDs on US index futures, metals and oil: as FX, with a one-hour daily break.
const NEAR_24H_HOURS = Object.freeze({
  tz: NY,
  sessions: [
    { days: [7], open: "18:00", close: "24:00" },
    { days: [1, 2, 3, 4], open: "00:00", close: "17:00" },
    { days: [1, 2, 3, 4], open: "18:00", close: "24:00" },
    { days: [5], open: "00:00", close: "17:00" },
  ],
});

const GERMANY_HOURS = Object.freeze({ tz: "Europe/Berlin", sessions: [{ days: [1, 2, 3, 4, 5], open: "01:15", close: "22:00" }] });
// Brent as OANDA quotes it: like the near-24-hour markets, but with a
// three-hour daily break, 17:00 to 20:00 New York time (confirmed against the
// stored candles in both summer and winter time).
const BRENT_HOURS = Object.freeze({
  tz: NY,
  sessions: [
    { days: [7], open: "20:00", close: "24:00" },
    { days: [1, 2, 3, 4], open: "00:00", close: "17:00" },
    { days: [1, 2, 3, 4], open: "20:00", close: "24:00" },
    { days: [5], open: "00:00", close: "17:00" },
  ],
});
const UK_HOURS = Object.freeze({ tz: "Europe/London", sessions: [{ days: [1, 2, 3, 4, 5], open: "01:00", close: "21:00" }] });
const US_STOCK_HOURS = Object.freeze({ tz: NY, sessions: [{ days: [1, 2, 3, 4, 5], open: "09:30", close: "16:00" }] });
const CRYPTO_HOURS = Object.freeze({ tz: "UTC", sessions: [{ days: [1, 2, 3, 4, 5, 6, 7], open: "00:00", close: "24:00" }] });

/** Financing is charged at 17:00 New York time; the triple day covers the weekend. */
export const ROLLOVER = Object.freeze({ tz: NY, time: "17:00" });

const fx = (symbol, overrides) => ({
  symbol,
  name: symbol,
  assetClass: "fx",
  quoteCurrency: symbol.slice(4, 7),
  baseCurrency: symbol.slice(0, 3),
  pipSize: symbol.endsWith("JPY") ? 0.01 : 0.0001,
  priceDecimals: symbol.endsWith("JPY") ? 3 : 5,
  contractSize: 100_000,
  minLots: 0.01,
  lotStep: 0.01,
  tradingHours: FX_HOURS,
  // Matches the tester's original defaults so existing FX results do not move.
  defaultCosts: { spreadPoints: 0.4, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 },
  financing: { longRateBps: -100, shortRateBps: -100, tripleDay: 3 },
  maxLeverageRetail: 30,
  dataSource: "tiingo-fx",
  brokerSymbols: { oanda: symbol.replace("/", "_") },
  aliases: [symbol.replace("/", "")],
  ...overrides,
});

const MAJOR_INDEX = { assetClass: "index", pipSize: 1, priceDecimals: 1, contractSize: 1, minLots: 0.1, lotStep: 0.1, maxLeverageRetail: 20, dataSource: "oanda" };
const INDEX_FINANCING = { longRateBps: -750, shortRateBps: -250, tripleDay: 5 };

const stock = (symbol, name) => ({
  symbol,
  name,
  assetClass: "stock",
  quoteCurrency: "USD",
  pipSize: 0.01,
  priceDecimals: 2,
  contractSize: 1,
  minLots: 1,
  lotStep: 1,
  tradingHours: US_STOCK_HOURS,
  defaultCosts: { spreadPoints: 2, slippagePoints: 1, commissionPerLotPerSide: 0.02 },
  financing: { longRateBps: -750, shortRateBps: -250, tripleDay: 5 },
  maxLeverageRetail: 5,
  dataSource: "tiingo-iex",
  brokerSymbols: {},
  aliases: [symbol, `${symbol}.US`, `#${symbol}`],
  limitations: ["Dividends and corporate actions are not modelled in backtests."],
});

const DEFINITIONS = [
  // ------------------------------------------------------------------ FX
  // The original four pairs come from Tiingo, as they always have; the rest
  // from OANDA, which has no tight hourly request limit.
  fx("EUR/USD", { name: "Euro / US Dollar" }),
  fx("GBP/USD", { name: "British Pound / US Dollar" }),
  fx("USD/JPY", { name: "US Dollar / Japanese Yen" }),
  fx("AUD/USD", { name: "Australian Dollar / US Dollar", maxLeverageRetail: 20 }),
  fx("USD/CAD", { dataSource: "oanda", name: "US Dollar / Canadian Dollar", defaultCosts: { spreadPoints: 0.8, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 } }),
  fx("USD/CHF", { dataSource: "oanda", name: "US Dollar / Swiss Franc", defaultCosts: { spreadPoints: 0.8, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 } }),
  fx("NZD/USD", { dataSource: "oanda", name: "New Zealand Dollar / US Dollar", maxLeverageRetail: 20, defaultCosts: { spreadPoints: 0.9, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 } }),
  fx("EUR/GBP", { dataSource: "oanda", name: "Euro / British Pound", defaultCosts: { spreadPoints: 0.8, slippagePoints: 0.2, commissionPerLotPerSide: 3.5 } }),

  // ------------------------------------------------------------ commodities
  {
    symbol: "XAU/USD", name: "Gold", assetClass: "commodity", quoteCurrency: "USD",
    pipSize: 0.01, priceDecimals: 2, contractSize: 100, minLots: 0.01, lotStep: 0.01,
    tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 25, slippagePoints: 5, commissionPerLotPerSide: 0 },
    financing: { longRateBps: -500, shortRateBps: -200, tripleDay: 3 },
    maxLeverageRetail: 20, dataSource: "oanda", brokerSymbols: { oanda: "XAU_USD" }, aliases: ["XAUUSD", "GOLD"],
  },
  {
    symbol: "XAG/USD", name: "Silver", assetClass: "commodity", quoteCurrency: "USD",
    pipSize: 0.001, priceDecimals: 3, contractSize: 5_000, minLots: 0.01, lotStep: 0.01,
    tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 25, slippagePoints: 5, commissionPerLotPerSide: 0 },
    financing: { longRateBps: -500, shortRateBps: -200, tripleDay: 3 },
    maxLeverageRetail: 10, dataSource: "oanda", brokerSymbols: { oanda: "XAG_USD" }, aliases: ["XAGUSD", "SILVER"],
  },
  {
    symbol: "WTI", name: "US Crude Oil (WTI)", assetClass: "commodity", quoteCurrency: "USD",
    pipSize: 0.01, priceDecimals: 2, contractSize: 1_000, minLots: 0.01, lotStep: 0.01,
    tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 3, slippagePoints: 1, commissionPerLotPerSide: 0 },
    financing: { longRateBps: -500, shortRateBps: -500, tripleDay: 5 },
    maxLeverageRetail: 10, dataSource: "oanda", brokerSymbols: { oanda: "WTICO_USD" }, aliases: ["USOIL", "OIL_CRUDE", "XTIUSD", "CL"],
  },
  {
    symbol: "BRENT", name: "Brent Crude Oil", assetClass: "commodity", quoteCurrency: "USD",
    pipSize: 0.01, priceDecimals: 2, contractSize: 1_000, minLots: 0.01, lotStep: 0.01,
    tradingHours: BRENT_HOURS,
    defaultCosts: { spreadPoints: 3, slippagePoints: 1, commissionPerLotPerSide: 0 },
    financing: { longRateBps: -500, shortRateBps: -500, tripleDay: 5 },
    maxLeverageRetail: 10, dataSource: "oanda", brokerSymbols: { oanda: "BCO_USD" }, aliases: ["UKOIL", "OIL_BRENT", "XBRUSD"],
  },

  // ---------------------------------------------------------------- indices
  { ...MAJOR_INDEX, symbol: "US30", name: "Dow Jones 30", quoteCurrency: "USD", tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 2, slippagePoints: 1, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "US30_USD" }, aliases: ["DJ30", "WS30", "DOW"] },
  { ...MAJOR_INDEX, symbol: "US500", name: "S&P 500", quoteCurrency: "USD", tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 0.5, slippagePoints: 0.25, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "SPX500_USD" }, aliases: ["SPX500", "US500", "SP500"] },
  { ...MAJOR_INDEX, symbol: "NAS100", name: "Nasdaq 100", quoteCurrency: "USD", tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 1.5, slippagePoints: 0.5, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "NAS100_USD" }, aliases: ["US100", "USTEC", "NDX"] },
  { ...MAJOR_INDEX, symbol: "GER40", name: "Germany 40 (DAX)", quoteCurrency: "EUR", tradingHours: GERMANY_HOURS,
    defaultCosts: { spreadPoints: 1.5, slippagePoints: 0.5, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "DE30_EUR" }, aliases: ["DE40", "DAX40", "GER30", "DE30"] },
  { ...MAJOR_INDEX, symbol: "UK100", name: "UK 100 (FTSE)", quoteCurrency: "GBP", tradingHours: UK_HOURS,
    defaultCosts: { spreadPoints: 1, slippagePoints: 0.5, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "UK100_GBP" }, aliases: ["FTSE100", "UKX"] },
  { ...MAJOR_INDEX, symbol: "JP225", name: "Japan 225 (Nikkei)", quoteCurrency: "USD", tradingHours: NEAR_24H_HOURS,
    defaultCosts: { spreadPoints: 8, slippagePoints: 2, commissionPerLotPerSide: 0 }, financing: INDEX_FINANCING,
    brokerSymbols: { oanda: "JP225_USD" }, aliases: ["J225", "JPN225", "NIKKEI"] },

  // ----------------------------------------------------------------- crypto
  {
    symbol: "BTC/USD", name: "Bitcoin", assetClass: "crypto", quoteCurrency: "USD",
    pipSize: 1, priceDecimals: 2, contractSize: 1, minLots: 0.01, lotStep: 0.01,
    tradingHours: CRYPTO_HOURS,
    defaultCosts: { spreadPoints: 30, slippagePoints: 10, commissionPerLotPerSide: 0 },
    // Charged every night, weekends included.
    financing: { longRateBps: -1825, shortRateBps: -1825, tripleDay: null },
    maxLeverageRetail: 2, dataSource: "tiingo-crypto", brokerSymbols: { oanda: "BTC_USD" }, aliases: ["BTCUSD", "XBTUSD", "BITCOIN"],
  },
  {
    symbol: "ETH/USD", name: "Ethereum", assetClass: "crypto", quoteCurrency: "USD",
    pipSize: 0.1, priceDecimals: 2, contractSize: 1, minLots: 0.01, lotStep: 0.01,
    tradingHours: CRYPTO_HOURS,
    defaultCosts: { spreadPoints: 20, slippagePoints: 5, commissionPerLotPerSide: 0 },
    financing: { longRateBps: -1825, shortRateBps: -1825, tripleDay: null },
    maxLeverageRetail: 2, dataSource: "tiingo-crypto", brokerSymbols: { oanda: "ETH_USD" }, aliases: ["ETHUSD", "ETHEREUM"],
  },

  // ----------------------------------------------------------------- stocks
  stock("AAPL", "Apple"),
  stock("MSFT", "Microsoft"),
  stock("NVDA", "NVIDIA"),
  stock("TSLA", "Tesla"),
  stock("AMZN", "Amazon"),
];

// Reference markets: prices a strategy may read as a signal, never traded and never
// listed with the tradable markets. They are US and German 10-year government bond
// CFD prices, so a price that rises means the yield fell.
const reference = (symbol, name, quoteCurrency, oandaName) => ({
  symbol,
  name,
  assetClass: "index",
  referenceOnly: true,
  quoteCurrency,
  pipSize: 0.01,
  priceDecimals: 3,
  contractSize: 1,
  minLots: 1,
  lotStep: 1,
  tradingHours: NEAR_24H_HOURS,
  defaultCosts: { spreadPoints: 0, slippagePoints: 0, commissionPerLotPerSide: 0 },
  financing: { longRateBps: 0, shortRateBps: 0, tripleDay: null },
  maxLeverageRetail: 1,
  dataSource: "oanda",
  brokerSymbols: { oanda: oandaName },
  aliases: [],
  limitations: ["Signal only: this market cannot be traded here. The price moves opposite to the yield."],
});

export const ASSET_CLASSES = Object.freeze(["fx", "commodity", "index", "crypto", "stock"]);

export const ASSET_CLASS_LABELS = Object.freeze({
  fx: "Forex",
  commodity: "Commodities",
  index: "Indices",
  crypto: "Crypto",
  stock: "Stocks",
});

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const INSTRUMENTS = deepFreeze(DEFINITIONS.map((item) => ({ limitations: [], ...item })));

const BY_SYMBOL = new Map(INSTRUMENTS.map((instrument) => [instrument.symbol, instrument]));

export const REFERENCE_INSTRUMENTS = deepFreeze([
  { limitations: [], ...reference("US10Y", "US 10-year Treasury (price)", "USD", "USB10Y_USD") },
  { limitations: [], ...reference("DE10Y", "German 10-year Bund (price)", "EUR", "DE10YB_EUR") },
].map((item) => ({ ...item, limitations: item.limitations })));
const REFERENCE_BY_SYMBOL = new Map(REFERENCE_INSTRUMENTS.map((instrument) => [instrument.symbol, instrument]));
export const REFERENCE_SYMBOLS = Object.freeze(REFERENCE_INSTRUMENTS.map((instrument) => instrument.symbol));

/** Whether a symbol is a signal-only reference market (US10Y, DE10Y). */
export function isReferenceSymbol(symbol) {
  return typeof symbol === "string" && REFERENCE_BY_SYMBOL.has(symbol);
}

export const INSTRUMENT_SYMBOLS = Object.freeze(INSTRUMENTS.map((instrument) => instrument.symbol));

/** The four pairs the product started with; free plans and legacy pages use these. */
export const ORIGINAL_FX_PAIRS = Object.freeze(["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]);

/** A tradable market, or a reference market (US10Y, DE10Y) that only stores prices. */
export function getInstrument(symbol) {
  return BY_SYMBOL.get(symbol) ?? REFERENCE_BY_SYMBOL.get(symbol) ?? null;
}

/** Like getInstrument, but an unknown symbol is a programming error. */
export function requireInstrument(symbol) {
  const instrument = BY_SYMBOL.get(symbol) ?? REFERENCE_BY_SYMBOL.get(symbol);
  if (!instrument) throw new Error(`Unknown instrument "${symbol}".`);
  return instrument;
}

export function isInstrumentSymbol(symbol) {
  return typeof symbol === "string" && BY_SYMBOL.has(symbol);
}

export function instrumentsByClass(assetClass) {
  return INSTRUMENTS.filter((instrument) => instrument.assetClass === assetClass);
}

/**
 * The FX pair needed to turn this instrument's P&L into US dollars, or null
 * when none is needed: USD-quoted markets, and FX pairs whose own price does
 * the conversion (USD/JPY, USD/CAD). EUR/GBP and UK100 need GBP/USD; GER40
 * needs EUR/USD.
 */
export function usdConversionSymbol(instrument) {
  const quote = instrument.quoteCurrency;
  if (quote === "USD" || (instrument.assetClass === "fx" && instrument.baseCurrency === "USD")) return null;
  const pair = INSTRUMENTS.find(
    (candidate) => candidate.assetClass === "fx" &&
      ((candidate.baseCurrency === quote && candidate.quoteCurrency === "USD") ||
        (candidate.baseCurrency === "USD" && candidate.quoteCurrency === quote)),
  );
  if (!pair) throw new Error(`No registry pair converts ${quote} into USD for ${instrument.symbol}.`);
  return pair.symbol;
}

export function isCfd(instrumentOrSymbol) {
  const instrument = typeof instrumentOrSymbol === "string" ? getInstrument(instrumentOrSymbol) : instrumentOrSymbol;
  return Boolean(instrument && instrument.assetClass !== "fx");
}

/**
 * Finds the registry instrument a broker's own symbol refers to, using the
 * known broker symbol first and then the aliases ("GOLD", "XAUUSD", "US100").
 * Broker suffixes such as "EURUSD.r" or "XAUUSDm" are ignored.
 */
export function matchBrokerSymbol(brokerId, brokerSymbol) {
  const exact = INSTRUMENTS.find((instrument) => instrument.brokerSymbols[brokerId] === brokerSymbol);
  if (exact) return exact;
  // Brokers decorate names by account type: EURUSD.r, EURUSDm (Exness), EURUSD+ (Vantage),
  // EURUSDmicro (XM Micro), #EURUSD. Strip those to find the market.
  const clean = String(brokerSymbol).toUpperCase().replace(/^[#]/, "").replace(/[._-].*$/, "").replace(/[+!#]+$/, "").replace(/[/_ ]/g, "");
  const trimmed = clean.replace(/(MICRO|MINI|STD|ZERO|PRO|ECN|RAW|M)$/, "");
  return (
    INSTRUMENTS.find((instrument) => [instrument.symbol.replace("/", ""), ...instrument.aliases].some((alias) => {
      const candidate = alias.toUpperCase().replace(/[/_ ]/g, "");
      return candidate === clean || candidate === trimmed;
    })) ?? null
  );
}

/**
 * How well a broker symbol names a market, lower is better, or null when it
 * is not this market at all. The market's own name (XAUUSD, US30) beats its
 * alternative names (GOLD, DOW), which on brokers that also list shares can
 * be stock tickers (Barrick Gold, Dow Inc). Undecorated beats decorated
 * (XAUUSD before XAUUSDm).
 *   0 own name · 1 main alias · 2 own name decorated · 3 main alias decorated
 *   4 other alias · 5 other alias decorated
 */
export function brokerSymbolRank(instrument, brokerSymbol) {
  if (matchBrokerSymbol("metaapi", brokerSymbol)?.symbol !== instrument.symbol) return null;
  const norm = (value) => String(value).toUpperCase().replace(/[/_ ]/g, "");
  const raw = norm(String(brokerSymbol).replace(/^[#]/, ""));
  const own = norm(instrument.symbol);
  const main = instrument.aliases[0] ? norm(instrument.aliases[0]) : null;
  if (raw === own) return 0;
  if (raw === main) return 1;
  const clean = raw.replace(/[._-].*$/, "").replace(/[+!#]+$/, "");
  const trimmed = clean.replace(/(MICRO|MINI|STD|ZERO|PRO|ECN|RAW|M)$/, "");
  if (clean === own || trimmed === own) return 2;
  if (main && (clean === main || trimmed === main)) return 3;
  const others = instrument.aliases.slice(1).map(norm);
  if (others.includes(raw)) return 4;
  return 5;
}
