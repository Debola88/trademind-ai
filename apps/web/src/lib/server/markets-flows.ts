import { consentCovers, currentConsents, getCountry, recordConsent, setCountry } from "@trademind/api/lib/consent/store";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import type { AuthUser } from "@trademind/api/lib/auth";
import { isEnabled } from "@trademind/shared/flags";
import {
  CFD_RISK_WARNING,
  CFD_RISK_WARNING_VERSION,
  cfdAllowedInCountry,
} from "@trademind/shared/instruments/market-access";
import { storedHistory, type StoredHistory } from "@trademind/api/lib/market-data-store";
import { ASSET_CLASS_LABELS, INSTRUMENTS, type Instrument } from "@trademind/shared/instruments/registry";
import type { FlowResult } from "./account-flows";

// Markets settings: which markets the picker shows this user, their country,
// and the CFD risk warning. Plain functions of (input, dependencies).

export type MarketsDeps = {
  cfdEnabled: () => boolean;
  getCountry: typeof getCountry;
  setCountry: typeof setCountry;
  currentConsents: typeof currentConsents;
  recordConsent: typeof recordConsent;
  /** Stored price history per market; markets without it cannot be tested or run yet. */
  history: (symbols: readonly string[]) => Promise<Map<string, StoredHistory>>;
};

export const realMarketsDeps: MarketsDeps = {
  cfdEnabled: () => isEnabled("cfd"),
  getCountry,
  setCountry,
  currentConsents,
  recordConsent,
  history: storedHistory,
};

/** What the browser needs to draw the picker and the contract-details popover. */
function describe(instrument: Instrument, includedInPlan: boolean, history: StoredHistory | null) {
  return {
    symbol: instrument.symbol,
    name: instrument.name,
    assetClass: instrument.assetClass,
    quoteCurrency: instrument.quoteCurrency,
    pipSize: instrument.pipSize,
    priceDecimals: instrument.priceDecimals,
    contractSize: instrument.contractSize,
    minLots: instrument.minLots,
    maxLeverageRetail: instrument.maxLeverageRetail,
    financing: instrument.financing,
    defaultCosts: instrument.defaultCosts,
    tradingHours: instrument.tradingHours,
    limitations: instrument.limitations,
    includedInPlan,
    hasData: history !== null,
    history,
  };
}

export type MarketView = ReturnType<typeof describe>;

export async function marketsFlow(user: AuthUser, deps = realMarketsDeps): Promise<FlowResult> {
  const cfdEnabled = deps.cfdEnabled();
  const { limits } = getEntitlements(user);
  const [country, consents] = cfdEnabled
    ? await Promise.all([deps.getCountry(user.id), deps.currentConsents(user.id)])
    : [null, {}];
  const cfdAllowed = cfdEnabled && cfdAllowedInCountry(country);
  const offered = INSTRUMENTS.filter((instrument) => instrument.assetClass === "fx" || cfdEnabled);
  const history = await deps.history(offered.map((instrument) => instrument.symbol));
  const markets = offered.map((instrument) => describe(instrument, limits.pairs.includes(instrument.symbol), history.get(instrument.symbol) ?? null));
  return {
    status: 200,
    body: {
      markets,
      assetClassLabels: ASSET_CLASS_LABELS,
      cfd: {
        enabled: cfdEnabled,
        country,
        allowedInCountry: cfdAllowed,
        riskAccepted: consentCovers(consents.cfd_risk, CFD_RISK_WARNING_VERSION),
        riskWarning: CFD_RISK_WARNING,
        riskWarningVersion: CFD_RISK_WARNING_VERSION,
      },
    },
  };
}

const COUNTRY_PATTERN = /^[A-Z]{2}$/;

/** { country } sets the country of residence; { acceptCfdRisk: true, version } records the warning. */
export async function updateMarketsFlow(
  user: AuthUser,
  body: unknown,
  evidence: { ip: string; userAgent: string | null },
  deps = realMarketsDeps,
): Promise<FlowResult> {
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};

  if ("country" in input) {
    const country = typeof input.country === "string" ? input.country.trim().toUpperCase() : "";
    if (!COUNTRY_PATTERN.test(country)) return { status: 400, body: { error: "Choose your country of residence." } };
    await deps.setCountry(user.id, country);
  }

  if (input.acceptCfdRisk === true) {
    if (!deps.cfdEnabled()) return { status: 403, body: { error: "CFD markets are not available yet." } };
    if (input.version !== CFD_RISK_WARNING_VERSION) {
      return { status: 409, body: { error: "The risk warning has changed. Read the current version and accept it again." } };
    }
    const country = await deps.getCountry(user.id);
    if (!cfdAllowedInCountry(country)) {
      return { status: 403, body: { error: country ? "CFD markets are not offered to residents of your country." : "Add your country of residence first." } };
    }
    await deps.recordConsent(
      user.id,
      "cfd_risk",
      { version: CFD_RISK_WARNING_VERSION, granted: true },
      { source: "markets-settings", ip: evidence.ip, userAgent: evidence.userAgent },
    );
  }

  return marketsFlow(user, deps);
}
