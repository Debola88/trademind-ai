export declare const CFD_RESTRICTED_COUNTRIES: readonly string[];
export declare const CFD_RISK_WARNING_VERSION: number;
export declare const CFD_RISK_WARNING: string;

export declare function cfdAllowedInCountry(country: string | null | undefined): boolean;

export type MarketAccessCode = "UNKNOWN_MARKET" | "CFD_DISABLED" | "COUNTRY_REQUIRED" | "CFD_RESTRICTED" | "CFD_RISK_NOT_ACCEPTED";

export declare function checkMarketAccess(input: {
  symbols: string[];
  cfdEnabled: boolean;
  country: string | null;
  cfdRiskAccepted: boolean;
}): { ok: true } | { ok: false; status: number; code: MarketAccessCode; message: string };
