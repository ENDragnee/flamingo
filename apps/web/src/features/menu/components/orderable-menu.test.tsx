import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { createMenuHandlers } from "../testing/menu-api";
import type { Quantities } from "../view-models/orderable-menu";
import { OrderableMenu } from "./orderable-menu.client";

beforeEach(() => server.use(...createMenuHandlers()));

/** A screen that keeps the round, as the order screens do. */
function Round({ start = {} }: { start?: Quantities }) {
  const [quantities, setQuantities] = useState(start);
  const change = (id: string, by: number) =>
    setQuantities((now) => ({ ...now, [id]: (now[id] ?? 0) + by }));
  return (
    <OrderableMenu
      quantities={quantities}
      onAdd={({ id }) => change(id, 1)}
      onRemove={({ id }) => change(id, -1)}
    />
  );
}

const tile = async (name: string) =>
  within((await screen.findByText(name, { selector: "b" })).closest("li")!);

describe("OrderableMenu", () => {
  it("adds an item with one serve in one tap, and takes it out again", async () => {
    renderWithProviders(<Round />);
    const user = userEvent.setup();
    const mojito = await tile("Mojito");
    expect(mojito.getByRole("button", { name: "Remove one Mojito" })).toBeDisabled();

    await user.click(mojito.getByRole("button", { name: "Add one Mojito" }));
    expect(mojito.getByRole("status")).toHaveTextContent("1");

    await user.click(mojito.getByRole("button", { name: "Remove one Mojito" }));
    expect(mojito.getByRole("status")).toHaveTextContent("0");
  });

  it("asks which serve when an item has several", async () => {
    renderWithProviders(<Round />);
    const user = userEvent.setup();
    const whisky = await tile("Johnnie Walker Black");
    expect(whisky.getByText("from")).toBeVisible();
    expect(whisky.queryByRole("button", { name: /^Add one/ })).not.toBeInTheDocument();

    await user.click(whisky.getByRole("button", { name: "Choose serves of Johnnie Walker Black" }));
    expect(whisky.getAllByRole("button", { name: /^Add one/ })).toHaveLength(3);
    await user.click(whisky.getByRole("button", { name: "Add one Johnnie Walker Black, Double" }));
    await user.click(whisky.getByRole("button", { name: "Add one Johnnie Walker Black, Single" }));

    await user.click(whisky.getByRole("button", { name: "Close serves of Johnnie Walker Black" }));
    expect(whisky.getByRole("button", { name: /^Choose serves/ })).toHaveTextContent("Choose · 2");
  });

  it("lists a sold-out item without letting it be added, only taken out", async () => {
    const menu = <Round start={{ "category-2-item-3-serve-1": 1 }} />;
    renderWithProviders(menu);
    const kitfo = await tile("Kitfo");
    expect(kitfo.getByText("Sold out")).toBeVisible();
    expect(kitfo.getByRole("button", { name: "Add one Kitfo" })).toBeDisabled();

    await userEvent.click(kitfo.getByRole("button", { name: "Remove one Kitfo" }));
    expect(kitfo.getByRole("status")).toHaveTextContent("0");
  });

  it("leaves hidden items out, and narrows by category and search", async () => {
    renderWithProviders(<Round />);
    const user = userEvent.setup();
    await tile("Firfir");
    expect(screen.queryByText("Ful")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Alcohol drinks" }));
    expect(screen.getByText("Tej")).toBeVisible();
    expect(screen.queryByText("Firfir")).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search the menu" }), "firfir");
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();
  });

  it("says so when the menu cannot be loaded", async () => {
    server.use(http.get("*/api/v1/menu", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<Round />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the menu");
  });
});
