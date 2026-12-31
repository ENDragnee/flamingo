import { OpenFeatureTestProvider } from "@openfeature/react-sdk";
import { screensFor, SYSTEM_ROLES, type SystemRoleKey } from "@waldo/capabilities";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from "@waldo/contracts";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { navigationGroups, STAFF_SCREENS } from "@/shared/staff-navigation";
import { navigationFor } from "../view-models/navigation";
import { StaffNav } from "./staff-nav.client";

let pathname = "/admin/staff";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const adminNav = (flagValueMap: Record<string, boolean> = {}) => (
  <OpenFeatureTestProvider domain="flamingo-staff" flagValueMap={flagValueMap}>
    <StaffNav groups={navigationGroups(STAFF_SCREENS.map((s) => s.path))} showHeadings />
  </OpenFeatureTestProvider>
);

/** What `read` finds in a role's sidebar, from its permissions, with the flags in `off` switched off. */
function inSidebarOf<T>(
  role: SystemRoleKey,
  off: readonly FeatureFlagKey[],
  read: (sidebar: HTMLElement) => T,
): T {
  const on = FEATURE_FLAG_KEYS.filter((key) => !off.includes(key));
  const screens = screensFor({
    id: role,
    role,
    grants: SYSTEM_ROLES[role].grants,
    flags: new Set(on),
    mustChangePassword: false,
  });
  const { unmount } = renderWithProviders(
    <OpenFeatureTestProvider
      domain="flamingo-staff"
      flagValueMap={Object.fromEntries(on.map((key) => [key, true]))}
    >
      <StaffNav groups={navigationFor(role, screens)} showHeadings={role === "admin"} />
    </OpenFeatureTestProvider>,
  );
  const found = read(screen.getAllByRole("navigation", { name: "Screens" })[0]!);
  unmount();
  return found;
}

/** The names in a role's sidebar, in order. */
const sidebarOf = (role: SystemRoleKey, off: readonly FeatureFlagKey[] = []) =>
  inSidebarOf(role, off, (sidebar) =>
    within(sidebar)
      .getAllByRole("link")
      .map((link) => link.textContent),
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

describe("StaffNav and feature flags", () => {
  it("leaves out the screens of a module whose flag the browser loaded as off", async () => {
    renderWithProviders(adminNav({ inn: false }));
    const sidebar = screen.getAllByRole("navigation", { name: "Screens" })[0];
    await waitFor(() =>
      expect(within(sidebar!).queryByRole("link", { name: "Room board" })).not.toBeInTheDocument(),
    );
    expect(within(sidebar!).queryByRole("link", { name: "Room status" })).not.toBeInTheDocument();
    expect(
      within(sidebar!).queryByRole("link", { name: "Rooms and rates" }),
    ).not.toBeInTheDocument();
    expect(within(sidebar!).getByRole("link", { name: "Floor" })).toBeInTheDocument();
    // The heading of a group left empty goes with it.
    expect(within(sidebar!).queryByText("Front desk")).not.toBeInTheDocument();
  });

  it("leaves out Reservations while the lounge is off, in the sidebar and the tab bar", async () => {
    renderWithProviders(
      <OpenFeatureTestProvider domain="flamingo-staff" flagValueMap={{ lounge: false }}>
        <StaffNav groups={navigationGroups(["/floor", "/reservations"])} showHeadings={false} />
      </OpenFeatureTestProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Reservations" })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByRole("link", { name: "Floor" })).toHaveLength(2);
  });

  it("leaves out Overview and Reports while reports are off, and keeps the activity log", async () => {
    renderWithProviders(adminNav({ reporting: false }));
    const sidebar = within(screen.getAllByRole("navigation", { name: "Screens" })[0]!);
    await waitFor(() =>
      expect(sidebar.queryByRole("link", { name: "Overview" })).not.toBeInTheDocument(),
    );
    expect(sidebar.queryByRole("link", { name: "Reports" })).not.toBeInTheDocument();
    expect(sidebar.getByRole("link", { name: "Activity log" })).toBeInTheDocument();
  });

  it("has Overview and Reports for admin, and neither for a cashier", () => {
    expect(sidebarOf("admin")[0]).toBe("Overview");
    expect(sidebarOf("admin")).toContain("Reports");
    expect(sidebarOf("cashier")).toEqual(["Approvals", "My day"]);
  });

  it("has Requests for front desk, Requests and Guest page for admin, and neither for a waiter", () => {
    expect(sidebarOf("front_desk")).toEqual([
      "Room board",
      "Bookings",
      "Reservations",
      "Requests",
      "My day",
    ]);
    expect(sidebarOf("admin")).toEqual(expect.arrayContaining(["Requests", "Guest page"]));
    expect(sidebarOf("waiter")).toEqual(["Floor", "Reservations", "My day"]);
  });

  it("leaves out Requests while they are off, for front desk and admin, and keeps Guest page", () => {
    expect(sidebarOf("front_desk", ["requests"])).toEqual([
      "Room board",
      "Bookings",
      "Reservations",
      "My day",
    ]);
    expect(sidebarOf("admin", ["requests"])).not.toContain("Requests");
    expect(sidebarOf("admin", ["requests"])).toContain("Guest page");
  });

  it("drops Requests when the browser loads the flag as off, in the sidebar and the tab bar", async () => {
    renderWithProviders(
      <OpenFeatureTestProvider domain="flamingo-staff" flagValueMap={{ requests: false }}>
        <StaffNav groups={navigationGroups(["/rooms", "/requests"])} showHeadings={false} />
      </OpenFeatureTestProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Requests" })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByRole("link", { name: "Room board" })).toHaveLength(2);
  });

  it("has Stock for the bartender, the kitchen and admin's Business setup, and not for a waiter or a cashier", () => {
    expect(sidebarOf("bartender")).toEqual(["Bar queue", "Stock", "My day"]);
    expect(sidebarOf("kitchen")).toEqual(["Kitchen queue", "Stock", "My day"]);
    expect(sidebarOf("waiter")).not.toContain("Stock");
    expect(sidebarOf("cashier")).not.toContain("Stock");
    const area = inSidebarOf(
      "admin",
      [],
      (sidebar) => within(sidebar).getByText("Business setup").parentElement!.textContent,
    );
    expect(area).toContain("Stock");
  });

  it("leaves out Stock while it is off, for the stations and admin, and keeps the Menu", () => {
    expect(sidebarOf("bartender", ["stock"])).toEqual(["Bar queue", "My day"]);
    expect(sidebarOf("kitchen", ["stock"])).toEqual(["Kitchen queue", "My day"]);
    expect(sidebarOf("admin", ["stock"])).not.toContain("Stock");
    expect(sidebarOf("admin", ["stock"])).toContain("Menu");
  });

  it("drops Stock when the browser loads the flag as off, in the sidebar and the tab bar", async () => {
    renderWithProviders(
      <OpenFeatureTestProvider domain="flamingo-staff" flagValueMap={{ stock: false }}>
        <StaffNav groups={navigationGroups(["/station/kitchen", "/stock"])} showHeadings={false} />
      </OpenFeatureTestProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Stock" })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByRole("link", { name: "Kitchen queue" })).toHaveLength(2);
  });

  it("shows every listed screen while the flags are on", () => {
    renderWithProviders(adminNav({ inn: true }));
    const sidebar = screen.getAllByRole("navigation", { name: "Screens" })[0];
    expect(within(sidebar!).getByRole("link", { name: "Room board" })).toBeInTheDocument();
  });
});
