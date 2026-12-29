import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentStaff } from "@/server/staff";
import { ABEL, boardTable, createFloorHandlers, ME, tabNamed } from "../testing/floor-api";
import { OpenTabsSection } from "./open-tabs-section";

const getStaff = vi.fn<() => Promise<Partial<CurrentStaff> | null>>();
vi.mock("@/server/staff", () => ({ getStaff: () => getStaff() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => {
  server.use(
    ...createFloorHandlers({
      tables: [boardTable("L2")],
      tabs: [tabNamed("Yonas"), tabNamed("Marta", { owner: ABEL })],
    }).handlers,
  );
});

describe("OpenTabsSection, on /station/bar", () => {
  it("shows every open tab to someone who opens tabs, and moves only their own", async () => {
    getStaff.mockResolvedValue({ id: ME.id, opensTabs: true });
    renderWithProviders(<>{await OpenTabsSection()}</>);
    expect(await screen.findByRole("button", { name: "Open a tab" })).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /^Move to a table/ })).toHaveLength(1);
  });

  it.each([
    ["someone who opens no tabs", { id: ME.id, opensTabs: false }],
    ["a signed-out visitor", null],
  ])("shows nothing to %s", async (_, staff) => {
    getStaff.mockResolvedValue(staff);
    expect(await OpenTabsSection()).toBeNull();
  });
});
