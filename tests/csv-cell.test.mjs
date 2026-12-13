import assert from "node:assert/strict";
import test from "node:test";
import { csvCell } from "../packages/shared/src/csv.mjs";

test("CSV cells: spreadsheet formulas are neutralised, numbers and plain text are kept", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://evil\",\"x\")"), `"'=HYPERLINK(""http://evil"",""x"")"`);
  assert.equal(csvCell("+cmd"), "'+cmd");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("-12.50"), "-12.50", "a negative amount stays a number");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell("line\r\nbreak"), '"line\r\nbreak"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(42), "42");
  assert.equal(csvCell("trader@example.com"), "trader@example.com");
});
