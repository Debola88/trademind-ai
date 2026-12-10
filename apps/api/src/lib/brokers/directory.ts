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
  /** Where it shows in the list. */
  group: "nigeria" | "worldwide";
  platforms: BrokerPlatform[];
  /** Adapters that can connect it, the recommended one first. */
  routes: BrokerId[];
  /** A broker-specific note shown with the steps, if any. */
  note?: string;
};

const MT = ["mt4", "mt5"] as BrokerPlatform[];
const MT_CT = ["mt4", "mt5", "ctrader"] as BrokerPlatform[];
const CENT_NOTE = "Cent accounts (balance shown in USC) can't be used, because orders are sized in your account's real currency. Use a standard, raw or zero-spread account.";

export const BROKER_DIRECTORY: DirectoryBroker[] = [
  // ------------------------------------------------ widely used in Nigeria
  { id: "exness", name: "Exness", aliases: [], group: "nigeria", platforms: MT, routes: ["metaapi"], note: `Standard accounts show symbols with an "m" on the end (EURUSDm); they are matched automatically. ${CENT_NOTE}` },
  { id: "hfm", name: "HFM", aliases: ["HotForex", "HF Markets"], group: "nigeria", platforms: MT, routes: ["metaapi"], note: CENT_NOTE },
  { id: "fxtm", name: "FXTM", aliases: ["ForexTime"], group: "nigeria", platforms: MT, routes: ["metaapi"], note: CENT_NOTE },
  { id: "xm", name: "XM", aliases: ["XM Global", "Trading Point"], group: "nigeria", platforms: MT, routes: ["metaapi"] },
  { id: "octa", name: "Octa", aliases: ["OctaFX"], group: "nigeria", platforms: MT, routes: ["metaapi"] },
  { id: "deriv", name: "Deriv", aliases: ["Binary.com"], group: "nigeria", platforms: ["mt5"], routes: ["metaapi"], note: "Use your Deriv MT5 Financial account. Synthetic (Derived) indices are not among the markets strategies trade." },
  { id: "fbs", name: "FBS", aliases: [], group: "nigeria", platforms: MT, routes: ["metaapi"], note: CENT_NOTE },
  { id: "justmarkets", name: "JustMarkets", aliases: ["JustForex"], group: "nigeria", platforms: MT, routes: ["metaapi"], note: CENT_NOTE },
  { id: "alpari", name: "Alpari", aliases: [], group: "nigeria", platforms: MT, routes: ["metaapi"], note: CENT_NOTE },
  { id: "instaforex", name: "InstaForex", aliases: ["InstaTrade"], group: "nigeria", platforms: MT, routes: ["metaapi"] },
  { id: "litefinance", name: "LiteFinance", aliases: ["LiteForex"], group: "nigeria", platforms: MT, routes: ["metaapi"] },
  { id: "avatrade", name: "AvaTrade", aliases: [], group: "nigeria", platforms: MT, routes: ["metaapi"] },
  { id: "tickmill", name: "Tickmill", aliases: [], group: "nigeria", platforms: MT, routes: ["metaapi"] },

  // ----------------------------------------------------------- worldwide
  { id: "icmarkets", name: "IC Markets", aliases: ["ICMarkets"], group: "worldwide", platforms: MT_CT, routes: ["ctrader", "metaapi"] },
  { id: "pepperstone", name: "Pepperstone", aliases: [], group: "worldwide", platforms: MT_CT, routes: ["ctrader", "metaapi"] },
  { id: "fxpro", name: "FxPro", aliases: [], group: "worldwide", platforms: MT_CT, routes: ["ctrader", "metaapi"] },
  { id: "fpmarkets", name: "FP Markets", aliases: ["FPMarkets"], group: "worldwide", platforms: MT_CT, routes: ["ctrader", "metaapi"] },
  { id: "roboforex", name: "RoboForex", aliases: [], group: "worldwide", platforms: MT_CT, routes: ["ctrader", "metaapi"], note: CENT_NOTE },
  { id: "vantage", name: "Vantage", aliases: ["Vantage Markets", "Vantage FX"], group: "worldwide", platforms: MT, routes: ["metaapi"], note: "Some accounts show symbols with a \"+\" on the end (EURUSD+); they are matched automatically." },
  { id: "admirals", name: "Admirals", aliases: ["Admiral Markets"], group: "worldwide", platforms: MT, routes: ["metaapi"] },
  { id: "eightcap", name: "Eightcap", aliases: [], group: "worldwide", platforms: MT, routes: ["metaapi"] },
  { id: "oanda", name: "OANDA", aliases: [], group: "worldwide", platforms: ["api"], routes: ["oanda"] },
  { id: "ig", name: "IG", aliases: ["IG Markets"], group: "worldwide", platforms: ["api"], routes: ["ig"] },
  { id: "capital", name: "Capital.com", aliases: ["Capital"], group: "worldwide", platforms: ["api"], routes: ["capital"] },
];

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
