import { consentCovers, currentConsents, getCountry } from "@trademind/api/lib/consent/store";
import { isEnabled } from "@trademind/shared/flags";
import { checkMarketAccess, CFD_RISK_WARNING_VERSION } from "@trademind/shared/instruments/market-access";
import { isCfd } from "@trademind/shared/instruments/registry";

/**
 * Whether this user may use these markets right now (CFD switch, country,
 * risk warning). FX-only requests never touch the database.
 */
export async function marketAccessFor(userId: string, symbols: string[]) {
  const needsCfdChecks = symbols.some((symbol) => isCfd(symbol));
  if (!needsCfdChecks) return checkMarketAccess({ symbols, cfdEnabled: false, country: null, cfdRiskAccepted: false });
  const [country, consents] = await Promise.all([getCountry(userId), currentConsents(userId)]);
  return checkMarketAccess({
    symbols,
    cfdEnabled: isEnabled("cfd"),
    country,
    cfdRiskAccepted: consentCovers(consents.cfd_risk, CFD_RISK_WARNING_VERSION),
  });
}
