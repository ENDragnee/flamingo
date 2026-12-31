import { afterEach, expect, it, vi } from "vitest";
import { guestMenu, guestTable } from "./public-page";

const calls: string[] = [];
const publicMenuRead = vi.fn();
const tableForCode = vi.fn();
vi.mock("next/cache", () => ({ io: async () => void calls.push("request") }));
vi.mock("./feature-flags", () => ({ guestFlags: vi.fn() }));
vi.mock("./public-site", () => ({
  bookableRoomTypes: vi.fn(),
  siteFacts: vi.fn(),
  publicMenuRead: () => {
    calls.push("menu");
    return publicMenuRead();
  },
  tableForCode: (qrCode: string) => {
    calls.push(`table ${qrCode}`);
    return tableForCode(qrCode);
  },
}));

afterEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
});

it("reads the menu only once there is a request, so the build never does", async () => {
  publicMenuRead.mockResolvedValue({ categories: [] });
  expect(await guestMenu()).toEqual({ categories: [] });
  expect(calls).toEqual(["request", "menu"]);
});

it("answers null when the menu cannot be read, and logs why", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("no database");
  publicMenuRead.mockRejectedValue(failure);
  expect(await guestMenu()).toBeNull();
  expect(log).toHaveBeenCalledWith("public site: reading the menu failed", failure);
});

it("reads a table by its code, also only once there is a request", async () => {
  tableForCode.mockResolvedValue({ label: "V1" });
  expect(await guestTable("code-V1")).toEqual({ state: "live", label: "V1" });
  expect(calls).toEqual(["request", "table code-V1"]);
});

it("calls a code out of date only when no live table has it", async () => {
  tableForCode.mockResolvedValue(null);
  expect(await guestTable("old")).toEqual({ state: "outOfDate" });

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("no database");
  tableForCode.mockRejectedValue(failure);
  expect(await guestTable("code-V1")).toEqual({ state: "unread" });
  expect(log).toHaveBeenCalledWith("public site: reading a table failed", failure);
});
