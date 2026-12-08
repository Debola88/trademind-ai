// The product name and one-line descriptions, defined once. Change them here.
export const BRAND_NAME = "CorraTrade";
export const BRAND_TAGLINE = "Strategy testing";
export const BRAND_DESCRIPTION = "Test forex trading strategies on historical data, with costs included.";
export const LEGAL_UPDATED = "7 December 2026";

// Versions of the legal documents users agree to. Raise a version when its
// document changes in a way users must accept again, and add a change note:
// signed-in users are then asked to accept before continuing, and the notes
// are what they are shown. The newest version is the text dated LEGAL_UPDATED.
export const TERMS_VERSION = 2;
export const PRIVACY_VERSION = 2;

/** What changed in each version, newest first, in plain language. */
export const LEGAL_CHANGES = Object.freeze([
  {
    termsVersion: 2,
    privacyVersion: 2,
    effectiveDate: "7 December 2026",
    summary: [
      "CorraTrade staff may view account information, including your saved strategies and their rules, for support, safety and moderation.",
      "Every staff view of a strategy and every change staff make to an account is recorded with who did it and when.",
      "Staff never see your password, broker login details or authenticator secret.",
    ],
  },
  {
    termsVersion: 1,
    privacyVersion: 1,
    effectiveDate: "3 November 2026",
    summary: ["The first published Terms of Service and Privacy Policy."],
  },
]);
