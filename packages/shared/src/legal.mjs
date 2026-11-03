// One version covers both the Terms of Service and the Privacy Policy. Change
// it (to the date of the change, YYYY-MM-DD) whenever either document is edited:
// it is shown as "Last updated" and recorded against each signup.
export const TERMS_VERSION = "2026-11-03";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-11-03" becomes "3 November 2026". */
export function legalDateText(version = TERMS_VERSION) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(version);
  if (!match) throw new Error(`Legal version must look like 2026-11-03, got "${version}".`);
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) throw new Error(`Legal version has no such month: "${version}".`);
  return `${Number(match[3])} ${month} ${match[1]}`;
}
