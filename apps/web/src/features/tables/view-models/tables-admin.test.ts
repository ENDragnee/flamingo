import { describe, expect, it } from "vitest";
import type { VenueSection, VenueTable } from "@/shared/pending-api/venue";
import {
  readTable,
  sectionGroups,
  shareSize,
  shift,
  tableStatus,
  waiterChoices,
} from "./tables-admin";

const section = (id: string, sortOrder: number): VenueSection => ({
  id,
  name: id,
  sortOrder,
  version: 0,
});
const table = (label: string, sectionId: string, over: Partial<VenueTable> = {}): VenueTable => ({
  id: label,
  label,
  sectionId,
  seats: 4,
  waiter: null,
  inUse: null,
  version: 0,
  ...over,
});

describe("sectionGroups", () => {
  const sections = [section("Lounge", 1), section("Veranda", 0), section("Bar", 2)];
  const tables = [table("V10", "Veranda"), table("L1", "Lounge"), table("V2", "Veranda")];
  const names = (ids?: string[]) =>
    sectionGroups(sections, tables, ids).map((group) => [
      group.section.name,
      ...group.tables.map(({ label }) => label),
    ]);

  it("lists sections in order, empty ones too, with V2 before V10", () => {
    expect(names()).toEqual([["Veranda", "V2", "V10"], ["Lounge", "L1"], ["Bar"]]);
  });

  it("shows an order that is still being saved", () => {
    expect(names(["Bar", "Lounge", "Veranda"]).map(([name]) => name)).toEqual([
      "Bar",
      "Lounge",
      "Veranda",
    ]);
  });
});

describe("shift", () => {
  it("moves one a place up or down", () => {
    expect(shift(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(shift(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  });
});

describe("tableStatus", () => {
  it("says why a table in use can't be removed", () => {
    expect(tableStatus(table("V1", "Veranda")).why).toBeNull();
    expect(tableStatus(table("V1", "Veranda", { inUse: "open_bill" })).why).toMatch(/open bill/);
    expect(tableStatus(table("V1", "Veranda", { inUse: "reserved" })).why).toMatch(/reservation/);
  });
});

describe("readTable", () => {
  it("reads a table, trimmed", () => {
    expect(readTable({ label: " V6 ", sectionId: "s", seats: " 4 " })).toEqual({
      details: { label: "V6", sectionId: "s", seats: 4 },
    });
  });

  it.each(["", "0", "-2", "2.5", "four", "1000"])("refuses %j seats", (seats) => {
    expect(readTable({ label: "V6", sectionId: "s", seats }).problems).toEqual({
      seats: "Enter how many seats, like 4",
    });
  });

  it("flags a missing label and section", () => {
    expect(
      Object.keys(readTable({ label: " ", sectionId: "", seats: "4" }).problems ?? {}),
    ).toEqual(["label", "sectionId"]);
  });
});

describe("shareSize", () => {
  it.each([
    [6, 2, "3 tables each"],
    [7, 2, "3 or 4 tables each"],
    [2, 2, "1 table each"],
    [1, 3, "0 or 1 table each"],
  ])("%i tables between %i", (tables, waiters, words) => {
    expect(shareSize(tables, waiters)).toBe(words);
  });
});

describe("waiterChoices", () => {
  const abel = { id: "a", name: "Abel" };
  const hana = { id: "h", name: "Hana" };

  it("keeps the table's own waiter even when no longer active", () => {
    expect(waiterChoices([abel], table("V1", "Veranda", { waiter: hana }))).toEqual([abel, hana]);
    expect(waiterChoices([abel], table("V1", "Veranda", { waiter: abel }))).toEqual([abel]);
  });
});
