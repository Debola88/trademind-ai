// Who may use CFDs. Separate from plan limits (which markets a plan includes):
// these rules come from regulation and apply to every plan.
//
// - CFDs must be switched on for the deployment (NEXT_PUBLIC_CFD_ENABLED).
// - The user's country must be known and must allow retail CFDs.
// - The user must have accepted the CFD risk warning (consent kind "cfd_risk").
//
// The restricted list is a starting point, not legal advice; confirm it for
// every market you serve.

import { getInstrument, isCfd } from "./registry.mjs";

/** ISO 3166-1 alpha-2 codes where retail CFD trading is prohibited. */
export const CFD_RESTRICTED_COUNTRIES = Object.freeze(["US", "BE"]);

export const CFD_RISK_WARNING_VERSION = 1;

export const CFD_RISK_WARNING =
  "CFDs are complex instruments and come with a high risk of losing money rapidly due to leverage. " +
  "Most retail investor accounts lose money when trading CFDs. Consider whether you understand how CFDs work " +
  "and whether you can afford to take the high risk of losing your money.";

export function cfdAllowedInCountry(country) {
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && !CFD_RESTRICTED_COUNTRIES.includes(country);
}

/**
 * @param {{ symbols: string[], cfdEnabled: boolean, country: string | null, cfdRiskAccepted: boolean }} input
 * @returns {{ ok: true } | { ok: false, status: number, code: string, message: string }}
 */
export function checkMarketAccess({ symbols, cfdEnabled, country, cfdRiskAccepted }) {
  const unknown = symbols.filter((symbol) => !getInstrument(symbol));
  if (unknown.length > 0) {
    return { ok: false, status: 400, code: "UNKNOWN_MARKET", message: `Unsupported market: ${unknown.join(", ")}.` };
  }
  const cfds = symbols.filter((symbol) => isCfd(symbol));
  if (cfds.length === 0) return { ok: true };

  if (!cfdEnabled) {
    return { ok: false, status: 403, code: "CFD_DISABLED", message: "CFD markets are not available yet." };
  }
  if (!country) {
    return { ok: false, status: 403, code: "COUNTRY_REQUIRED", message: "Add your country of residence in Settings to use CFD markets." };
  }
  if (!cfdAllowedInCountry(country)) {
    return { ok: false, status: 403, code: "CFD_RESTRICTED", message: "CFD markets are not offered to residents of your country." };
  }
  if (!cfdRiskAccepted) {
    return { ok: false, status: 403, code: "CFD_RISK_NOT_ACCEPTED", message: "Read and accept the CFD risk warning to use these markets." };
  }
  return { ok: true };
}
