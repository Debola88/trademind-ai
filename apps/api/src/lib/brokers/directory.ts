// The brokers traders look for by name on the connect screen. Each one is
// reached through an adapter that already exists: most retail FX brokers run
// MetaTrader 4/5 (reached through MetaApi), some also offer cTrader, and a few
// have their own API. Adding a broker here needs no new adapter as long as it
// runs one of those platforms.
//
// Keep the platform lists to what each broker is known to offer; the steps
// shown to the trader are generated from the route, so they stay accurate.

import type { BrokerId } from "./types";

export type BrokerPlatform = "mt4" | "mt5" | "ctrader" | "api";

export type DirectoryBroker = {
  id: string;
  name: string;
  /** Other names traders search for (old brand names, short forms). */
  aliases: string[];
  platforms: BrokerPlatform[];
  /** Adapters that can connect it, the recommended one first. */
  routes: BrokerId[];
  /** A broker-specific note shown with the steps, if any. */
  note?: string;
};

const MT = ["mt4", "mt5"] as BrokerPlatform[];
const MT4 = ["mt4"] as BrokerPlatform[];
const MT_CT = ["mt4", "mt5", "ctrader"] as BrokerPlatform[];
const CENT_NOTE = "Cent accounts (balance shown in USC) can't be used, because orders are sized in your account's real currency. Use a standard, raw or zero-spread account.";

// Prop firms give a trading account (login, password, server) once a challenge
// is bought; it connects like any other account on the same platform.
const PROP_NOTE =
  "Prop firm account: connect the challenge account the firm emailed you (login, password and server). Challenge accounts are usually demo accounts at the firm, so choose Practice. Turn on Challenge Guard on the strategy so it stops before the firm's daily or total loss limit. Some firms refuse payouts when many traders place identical trades, so check the firm's rules on automated trading and copy trading first.";
const MT5 = ["mt5"] as BrokerPlatform[];
const MT5_CT = ["mt5", "ctrader"] as BrokerPlatform[];

const viaMt = (id: string, name: string, extra: Partial<DirectoryBroker> = {}): DirectoryBroker => ({ id, name, aliases: [], platforms: MT, routes: ["metaapi"], ...extra });
const viaApi = (id: string, name: string, route: BrokerId, aliases: string[] = []): DirectoryBroker => ({ id, name, aliases, platforms: ["api"], routes: [route] });
const viaMtOrCtrader = (id: string, name: string, extra: Partial<DirectoryBroker> = {}): DirectoryBroker => ({ id, name, aliases: [], platforms: MT_CT, routes: ["ctrader", "metaapi"], ...extra });

/** Every named broker, listed alphabetically with no grouping. */
export const BROKER_DIRECTORY: DirectoryBroker[] = [
  viaMt("admirals", "Admirals", { aliases: ["Admiral Markets"] }),
  viaMt("alpari", "Alpari", { note: CENT_NOTE }),
  viaMt("atfx", "ATFX"),
  viaMt("avatrade", "AvaTrade"),
  viaMt("axi", "Axi", { aliases: ["AxiTrader"], platforms: MT4 }),
  viaMt("blackbull", "BlackBull Markets", { aliases: ["BlackBull"] }),
  viaApi("capital", "Capital.com", "capital", ["Capital"]),
  viaMt("cityindex", "City Index", { platforms: MT4 }),
  viaMt("cmc", "CMC Markets", { aliases: ["CMC"], platforms: MT4 }),
  viaMt("darwinex", "Darwinex"),
  viaMt("deriv", "Deriv", { aliases: ["Binary.com"], platforms: ["mt5"], note: "Use your Deriv MT5 Financial account. Synthetic (Derived) indices are not among the markets strategies trade." }),
  viaMt("dooprime", "Doo Prime"),
  viaMt("dukascopy", "Dukascopy", { platforms: MT4 }),
  viaMt("eightcap", "Eightcap"),
  viaMt("exness", "Exness", { note: `Standard accounts show symbols with an "m" on the end (EURUSDm); they are matched automatically. ${CENT_NOTE}` }),
  viaMt("fbs", "FBS", { note: CENT_NOTE }),
  viaMt("fxcm", "FXCM", { platforms: MT4 }),
  viaMtOrCtrader("fpmarkets", "FP Markets", { aliases: ["FPMarkets"] }),
  viaMtOrCtrader("fusion", "Fusion Markets"),
  viaMtOrCtrader("fxpro", "FxPro"),
  viaMt("fxtm", "FXTM", { aliases: ["ForexTime"], note: CENT_NOTE }),
  viaMtOrCtrader("gomarkets", "GO Markets"),
  viaMt("hfm", "HFM", { aliases: ["HotForex", "HF Markets"], note: CENT_NOTE }),
  viaMtOrCtrader("icmarkets", "IC Markets", { aliases: ["ICMarkets"] }),
  viaApi("ig", "IG", "ig", ["IG Markets"]),
  viaMt("instaforex", "InstaForex", { aliases: ["InstaTrade"] }),
  viaMt("justmarkets", "JustMarkets", { aliases: ["JustForex"], note: CENT_NOTE }),
  viaMt("litefinance", "LiteFinance", { aliases: ["LiteForex"] }),
  viaMt("moneta", "Moneta Markets"),
  viaApi("oanda", "OANDA", "oanda"),
  viaMt("octa", "Octa", { aliases: ["OctaFX"] }),
  viaMtOrCtrader("pepperstone", "Pepperstone"),
  viaMtOrCtrader("roboforex", "RoboForex", { note: CENT_NOTE }),
  viaMt("swissquote", "Swissquote"),
  viaMt("thinkmarkets", "ThinkMarkets", { aliases: ["ThinkForex"] }),
  viaMt("tickmill", "Tickmill"),
  viaMt("titanfx", "Titan FX"),
  viaMt("ultima", "Ultima Markets"),
  viaMt("vantage", "Vantage", { aliases: ["Vantage Markets", "Vantage FX"], note: "Some accounts show symbols with a \"+\" on the end (EURUSD+); they are matched automatically." }),
  viaMt("xm", "XM", { aliases: ["XM Global", "Trading Point"] }),
  // Prop firms (listed with everything else, by name).
  viaMtOrCtrader("ftmo", "FTMO", { note: PROP_NOTE }),
  viaMtOrCtrader("fundednext", "FundedNext", { aliases: ["Funded Next"], note: PROP_NOTE }),
  viaMt("the5ers", "The5ers", { aliases: ["The 5ers", "Five Percent Online"], platforms: MT5, note: PROP_NOTE }),
  viaMt("fundingpips", "FundingPips", { aliases: ["Funding Pips"], platforms: MT5, note: PROP_NOTE }),
  viaMtOrCtrader("alphacapital", "Alpha Capital", { aliases: ["Alpha Capital Group"], platforms: MT5_CT, note: PROP_NOTE }),
  viaMt("fxify", "FXIFY", { note: PROP_NOTE }),
  viaMtOrCtrader("e8markets", "E8 Markets", { aliases: ["E8 Funding", "E8"], platforms: MT5_CT, note: PROP_NOTE }),
  viaMt("blueguardian", "Blue Guardian", { platforms: MT5, note: PROP_NOTE }),
].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

/** Plain steps for connecting a named broker through one route. */
export function connectSteps(broker: Pick<DirectoryBroker, "name" | "platforms">, route: BrokerId): string[] {
  const name = broker.name;
  if (route === "metaapi") {
    const platform = broker.platforms.includes("mt4") && broker.platforms.includes("mt5") ? "MT4 or MT5" : broker.platforms.includes("mt5") ? "MT5" : "MT4";
    return [
      `In your ${name} account area, open (or create) the ${platform} account to trade. For practice, create a demo account. Note its login number, trading password and server name.`,
      `At metaapi.cloud, sign up and add the account: choose ${platform}, then enter that login, password and the ${name} server name exactly as ${name} shows it.`,
      "Still in MetaApi, generate an API token with trading access to that account.",
      "Paste the token below, press Check details, then pick the account.",
    ];
  }
  if (route === "ctrader") {
    return [
      `Open a cTrader account with ${name} (a demo account for practice) and sign in to cTrader with your cTrader ID.`,
      "At openapi.ctrader.com, sign in with the same cTrader ID and add an application. Once it is active, copy its Client ID and Secret, then get an access token (and its refresh token) with the trading scope from its Playground.",
      "Fill them in below, press Check details, then pick the account.",
    ];
  }
  return [`Fill in the ${name} details below, press Check details, then pick the account.`];
}

/** The directory as the connect screen needs it. */
export function brokerDirectory() {
  return BROKER_DIRECTORY.map((broker) => ({
    ...broker,
    steps: Object.fromEntries(broker.routes.map((route) => [route, connectSteps(broker, route)])) as Partial<Record<BrokerId, string[]>>,
  }));
}
