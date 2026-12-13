// One CSV cell, safe to open in a spreadsheet. Quotes, commas and line breaks
// are quoted; text starting with = + - @ (or a tab / carriage return) is
// prefixed with ' so Excel and Sheets show it instead of running it as a
// formula (a name like =HYPERLINK(...) in an export is a known attack).
// Plain numbers, including negative ones, are left as numbers.

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** @param {unknown} value */
export function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(text) && !NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
