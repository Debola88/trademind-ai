export type AssetClass = "fx" | "commodity" | "index" | "crypto" | "stock";
export type DataSource = "tiingo-fx" | "tiingo-crypto" | "tiingo-iex" | "oanda";
export type BrokerId = "oanda" | "metaapi" | "ctrader" | "ig" | "capital";

export type TradingSession = { days: number[]; open: string; close: string };
export type TradingHours = { tz: string; sessions: TradingSession[] };

export type Instrument = {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** A signal-only market (US10Y, DE10Y): prices are stored for strategies to read, never traded. */
  referenceOnly?: boolean;
  quoteCurrency: string;
  baseCurrency?: string;
  /** One point (pip) in price units. */
  pipSize: number;
  priceDecimals: number;
  /** Units of the underlying in one lot. */
  contractSize: number;
  minLots: number;
  lotStep: number;
  tradingHours: TradingHours;
  defaultCosts: { spreadPoints: number; slippagePoints: number; commissionPerLotPerSide: number };
  /** Annual rates in basis points; negative is a charge. tripleDay is an ISO weekday or null for nightly. */
  financing: { longRateBps: number; shortRateBps: number; tripleDay: number | null };
  maxLeverageRetail: number;
  dataSource: DataSource;
  brokerSymbols: Partial<Record<BrokerId, string>>;
  aliases: readonly string[];
  limitations: readonly string[];
};

export declare const ROLLOVER: Readonly<{ tz: string; time: string }>;
export declare const ASSET_CLASSES: readonly AssetClass[];
export declare const ASSET_CLASS_LABELS: Readonly<Record<AssetClass, string>>;
export declare const INSTRUMENTS: readonly Instrument[];
export declare const INSTRUMENT_SYMBOLS: readonly string[];
export declare const REFERENCE_INSTRUMENTS: readonly Instrument[];
export declare const REFERENCE_SYMBOLS: readonly string[];
export declare function isReferenceSymbol(symbol: unknown): symbol is string;
export declare const ORIGINAL_FX_PAIRS: readonly string[];

export declare function getInstrument(symbol: string): Instrument | null;
export declare function requireInstrument(symbol: string): Instrument;
export declare function isInstrumentSymbol(symbol: unknown): symbol is string;
export declare function instrumentsByClass(assetClass: AssetClass): Instrument[];
export declare function usdConversionSymbol(instrument: Instrument): string | null;
export declare function isCfd(instrument: Instrument | string): boolean;
export declare function matchBrokerSymbol(brokerId: BrokerId, brokerSymbol: string): Instrument | null;
/** How well a broker symbol names a market (0 best), or null when it is another market. */
export declare function brokerSymbolRank(instrument: Instrument, brokerSymbol: string): number | null;
