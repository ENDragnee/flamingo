import type { PublicMenu, PublicMenuItem } from "@waldo/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MenuList } from "./menu-list.client";
import { GuestMenu } from "./menu-screen";

const guestMenu = vi.fn<() => Promise<PublicMenu | null>>();
vi.mock("@/server/public-page", () => ({ guestMenu: () => guestMenu() }));

const item = (name: string, fields: Partial<PublicMenuItem> = {}): PublicMenuItem => ({
  id: name,
  name,
  description: null,
  tags: [],
  soldOut: false,
  serves: [{ name: "Regular", price: 48_000 }],
  ...fields,
});

const drinks = {
  id: "drinks",
  name: "Drinks",
  items: [
    item("Tej", {
      serves: [
        { name: "Glass", price: 12_000 },
        { name: "Bottle", price: 60_050 },
      ],
    }),
  ],
  children: [{ id: "beer", name: "Beer", items: [item("Habesha")] }],
};
const food = {
  id: "food",
  name: "Food",
  items: [
    item("Kitfo", { description: "Minced beef with mitmita", tags: ["Spicy"], soldOut: true }),
    item("Shiro"),
  ],
  children: [],
};
const MENU: PublicMenu = { categories: [drinks, food] };

/** The row of an item, not one of its serves. */
const row = (name: string) => screen.getByText(name).closest("li")!;

describe("the menu's list", () => {
  it("shows every category with what is inside it", () => {
    render(<MenuList menu={MENU} />);
    const section = within(screen.getByRole("region", { name: "Drinks" }));
    expect(section.getByRole("heading", { level: 3, name: "Beer" })).toBeInTheDocument();
    expect(section.getByText("Habesha")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Food" })).toHaveTextContent("Shiro");
  });

  it("shows one price beside the name, and several with what each is for", () => {
    render(<MenuList menu={MENU} />);
    expect(row("Shiro")).toHaveTextContent(/^Shiro\s+480\.00 ETB$/);
    const serves = within(screen.getByRole("list", { name: "Tej prices" }));
    expect(serves.getAllByRole("listitem").map((serve) => serve.textContent)).toEqual([
      "Glass 120.00 ETB",
      "Bottle 600.50 ETB",
    ]);
  });

  it("keeps a sold-out item, marked, with its description and tags", () => {
    render(<MenuList menu={MENU} />);
    for (const text of ["Sold out", "Spicy", "Minced beef with mitmita", "480.00 ETB"]) {
      expect(row("Kitfo")).toHaveTextContent(text);
    }
    expect(screen.getAllByText("Sold out")).toHaveLength(1);
  });

  it("shows one category at a time from its chip", async () => {
    const user = userEvent.setup();
    render(<MenuList menu={MENU} />);
    await user.click(screen.getByRole("button", { name: "Food" }));
    expect(screen.getByRole("button", { name: "Food" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("region", { name: "Drinks" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("region")).toHaveLength(2);
  });

  it("goes back to everything when the chosen category leaves the menu", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<MenuList menu={MENU} />);
    await user.click(screen.getByRole("button", { name: "Food" }));
    rerender(<MenuList menu={{ categories: [drinks, { ...food, id: "mains", name: "Mains" }] }} />);
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("region")).toHaveLength(2);
  });

  it("has no chips to choose from with one category", () => {
    render(<MenuList menu={{ categories: [food] }} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("the menu page", () => {
  it("shows the menu", async () => {
    guestMenu.mockResolvedValue(MENU);
    render(await GuestMenu());
    expect(screen.getByText("Shiro")).toBeInTheDocument();
  });

  it("sends a guest to the staff while the menu is empty", async () => {
    guestMenu.mockResolvedValue({ categories: [] });
    render(await GuestMenu());
    expect(screen.getByText(/Our menu is not here yet/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the menu cannot be read", async () => {
    guestMenu.mockResolvedValue(null);
    render(await GuestMenu());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "We can't show the menu right now. Reload the page to try again, or ask our staff.",
    );
  });
});
