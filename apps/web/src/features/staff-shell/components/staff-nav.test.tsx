import { renderWithProviders } from "@waldo/testing/render";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { navigationGroups, STAFF_SCREENS } from "@/shared/staff-navigation";
import { StaffNav } from "./staff-nav.client";

let pathname = "/admin/staff";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const adminNav = () => (
  <StaffNav groups={navigationGroups(STAFF_SCREENS.map((s) => s.path))} showHeadings />
);

beforeEach(() => {
  pathname = "/admin/staff";
});

describe("StaffNav tab bar", () => {
  it("names the menu in aria-controls only while it is open", async () => {
    renderWithProviders(adminNav());
    const more = screen.getByRole("button", { name: "More" });
    expect(more).not.toHaveAttribute("aria-controls");

    await userEvent.setup().click(more);
    const id = more.getAttribute("aria-controls");
    expect(id).toBeTruthy();
    expect(document.getElementById(id ?? "")).toBeInTheDocument();
  });

  it("closes the More menu when the screen changes, as on the browser's back button", async () => {
    const { rerender } = renderWithProviders(adminNav());
    await userEvent.setup().click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("list")).toBeInTheDocument();

    pathname = "/floor";
    rerender(adminNav());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps the menu closed on coming back to the screen it was opened on", async () => {
    const { rerender } = renderWithProviders(adminNav());
    await userEvent.setup().click(screen.getByRole("button", { name: "More" }));

    pathname = "/floor";
    rerender(adminNav());
    pathname = "/admin/staff";
    rerender(adminNav());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
