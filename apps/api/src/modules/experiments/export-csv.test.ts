import { describe, expect, it } from "vitest";
import { csvCell } from "./export-csv.ts";

describe("experiment CSV cells", () => {
  it("quotes text and preserves Unicode, embedded quotes, delimiters and line breaks", () => {
    expect(csvCell('Café, "returns"\r\n30 days')).toBe('"Café, ""returns""\r\n30 days"');
  });

  it.each(["=1+1", " +1", "-2", "@SUM(A1)", "\ttext", "\rtext", "\ntext"])(
    "escapes spreadsheet-sensitive text %j",
    (value) => expect(csvCell(value)).toBe(`"'${value}"`),
  );

  it("distinguishes unavailable values from zero and false", () => {
    expect([null, undefined, 0, false, -1].map(csvCell)).toEqual(["", "", "0", "false", "-1"]);
  });
});
