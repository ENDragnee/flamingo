import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { createMenuHandlers } from "../testing/menu-api";
import { MenuAdmin } from "./menu-admin.client";

beforeEach(() => server.use(...createMenuHandlers()));

// By text: working out the accessible name of every row is slow in jsdom.
const row = (name: string) => screen.getByText(name, { selector: "b" }).closest("tr")!;

describe("MenuAdmin", () => {
  it("lists items with their station, prices and status", async () => {
    renderWithProviders(<MenuAdmin />);
    await screen.findByRole("table", { name: "Menu" });

    expect(row("Mojito")).toHaveTextContent("Bar380.00 ETBAvailable");
    expect(row("Kitfo")).toHaveTextContent("Sold out");
    expect(row("Ful")).toHaveTextContent("Hidden");
    const whisky = within(row("Johnnie Walker Black"));
    expect(whisky.getByText("Single")).toBeVisible();
    expect(whisky.getByText("5,200.00 ETB")).toBeVisible();
    expect(screen.queryByText("Regular")).not.toBeInTheDocument();
  });

  it("narrows by category, with the ones inside it, and by search", async () => {
    renderWithProviders(<MenuAdmin />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Alcohol drinks" }));
    expect(row("Mojito")).toBeVisible();
    expect(screen.queryByText("Kitfo")).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search the menu" }), "kitfo");
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "All" }));
    expect(row("Kitfo")).toBeVisible();
    expect(screen.getByText("1 item")).toBeVisible();
  });

  it("says so when the menu cannot be loaded", async () => {
    server.use(http.get("*/api/v1/menu/items", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<MenuAdmin />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the menu");
  });
});
