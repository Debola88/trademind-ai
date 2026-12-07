// Every supported broker. Adding one: write an adapter implementing
// BrokerAdapter (types.ts), add it here, and add its symbols or search rules.

import { capital } from "./capital";
import { ctrader } from "./ctrader";
import { ig } from "./ig";
import { metaapi } from "./metaapi";
import { oanda } from "./oanda";
import type { BrokerAdapter, BrokerId } from "./types";

const ADAPTERS: Record<BrokerId, BrokerAdapter> = { oanda, metaapi, ctrader, ig, capital };

export const BROKER_IDS = Object.keys(ADAPTERS) as BrokerId[];

export function getBroker(id: string): BrokerAdapter | null {
  return (ADAPTERS as Record<string, BrokerAdapter>)[id] ?? null;
}

/** What the connect screen needs to show each broker. */
export function brokerCatalog() {
  return BROKER_IDS.map((id) => {
    const adapter = ADAPTERS[id];
    return {
      id,
      name: adapter.name,
      description: adapter.description,
      environments: adapter.environments,
      fields: adapter.credentialFields,
      // One-click sign-in, offered only when the platform has its own cTrader
      // app. Without it, traders connect with their own app's details, so
      // every broker works with nothing configured by the site owner.
      oauth: id === "ctrader" && Boolean(process.env.CTRADER_CLIENT_ID && process.env.CTRADER_CLIENT_SECRET),
      available: true,
    };
  });
}
