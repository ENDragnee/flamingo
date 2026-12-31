import { afterEach, expect, it, vi } from "vitest";
import { guestMenu } from "./public-page";

const calls: string[] = [];
const publicMenuRead = vi.fn();
vi.mock("next/cache", () => ({ io: async () => void calls.push("request") }));
vi.mock("./feature-flags", () => ({ guestFlags: vi.fn() }));
vi.mock("./public-site", () => ({
  bookableRoomTypes: vi.fn(),
  siteFacts: vi.fn(),
  publicMenuRead: () => {
    calls.push("menu");
    return publicMenuRead();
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
