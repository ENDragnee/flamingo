import { beforeEach, expect, it, vi } from "vitest";
import { readCode } from "@/features/tables/testing/read-code";
import { drawCode, drawnTableCodes } from "./table-codes";

const requirePermission = vi.fn<(permission: string) => Promise<unknown>>();
const list = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock("./staff", () => ({
  requirePermission: (permission: string) => requirePermission(permission),
}));
vi.mock("./api/venue/qr-codes", () => ({
  qrCodes: { list: (...args: unknown[]) => list(...args) },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const LINK = "https://flamingo.example.com/t/b4Zk-9_QwErTyUiOpAsDfg";
const ENTRY = {
  id: "table-1",
  label: "V1",
  section: { id: "section-1", name: "Veranda" },
  link: LINK,
  qrIssuedAt: "2026-12-30T10:00:00.000Z",
  version: 3,
};

beforeEach(() => {
  requirePermission.mockReset().mockResolvedValue({ id: "admin" });
  list.mockReset().mockResolvedValue({ ok: true, value: [ENTRY] });
});

it("draws a code that holds exactly the table's link", async () => {
  const drawn = await drawnTableCodes();
  expect(drawn?.codes).toHaveLength(1);
  expect(readCode(drawn!.codes[0]!.image)).toBe(LINK);
});

it("draws long and short links as they are", () => {
  for (const link of [
    "http://localhost:3000/t/abc",
    `https://${"long-name.".repeat(9)}et/t/A_-9`,
  ]) {
    expect(readCode(drawCode(link))).toBe(link);
  }
});

it("leaves four light squares around the code, which a scanner needs", () => {
  const svg = decodeURIComponent(drawCode(LINK));
  const size = Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1]);
  // A code has 17 squares and 4 more for each of its versions.
  expect((size - 2 * 4 - 17) % 4).toBe(0);
  expect(/ d="M4 4h7/.test(svg)).toBe(true);
});

it("reads nothing for someone who may not manage tables", async () => {
  requirePermission.mockRejectedValue(new Error("refused"));
  await expect(drawnTableCodes()).rejects.toThrow("refused");
  expect(requirePermission).toHaveBeenCalledWith("venue.table.manage");
  expect(list).not.toHaveBeenCalled();
});

it("answers null when the codes cannot be read", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  list.mockRejectedValue(new Error("no database"));
  expect(await drawnTableCodes()).toBeNull();
  list.mockResolvedValue({ ok: false, error: { code: "unavailable", message: "Not now" } });
  expect(await drawnTableCodes()).toBeNull();
  expect(logged).toHaveBeenCalledTimes(2);
  logged.mockRestore();
});
