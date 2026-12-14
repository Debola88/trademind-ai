import assert from "node:assert/strict";
import test from "node:test";
import { csvCell, toCsv } from "@trademind/shared/export/csv";

test("cells that a spreadsheet would run as formulas are defused", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("-5"), "-5");
});

test("quotes, commas, line breaks, dates and empty cells", () => {
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell("a\nb"), '"a\nb"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(new Date(Date.UTC(2026, 0, 2))), "2026-01-02T00:00:00.000Z");
  assert.equal(csvCell({ a: 1 }), '"{""a"":1}"');
});

test("a header row then one line per record", () => {
  assert.equal(toCsv(["a", "b"], [{ a: 1, b: "x,y" }, { a: 2 }]), 'a,b\r\n1,"x,y"\r\n2,\r\n');
});
