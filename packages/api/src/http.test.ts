import { describe, expect, it } from "vitest";
import { csvResponse } from "./http";

/** The `text/csv` answer of the exports (FEATURE-0701 task 1.3; EPIC-07/D14). */
describe("csvResponse", () => {
  it("answers UTF-8 CSV with a byte-order mark, as an attachment that is not cached", async () => {
    const response = csvResponse({
      filename: "flamingo-revenue-2026-12-01-to-2026-12-07.csv",
      content: "Date,Revenue\r\n2026-12-01,1234.50\r\n",
      rows: 1,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="flamingo-revenue-2026-12-01-to-2026-12-07.csv"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("Date,Revenue\r\n2026-12-01,1234.50\r\n");
  });

  it("keeps a file name to safe characters", () => {
    const response = csvResponse({ filename: 'a"b\r\nc.csv', content: "", rows: 0 });
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="a_b__c.csv"');
  });
});
