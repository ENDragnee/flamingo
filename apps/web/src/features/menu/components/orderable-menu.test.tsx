import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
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

/** Johnnie Walker Black, with a single, a double and a bottle. */
const WHISKY = "category-7-item-1";

/** Has the API answer these servings left, by serve id. */
const servingsLeft = (serves: Record<string, number>, tracking = true) =>
  server.use(
    http.get("*/api/v1/stock/servings-left", () =>
      HttpResponse.json({
        data: {
          tracking,
          serves: Object.entries(serves).map(([serveId, left]) => ({ serveId, left })),
        },
      }),
    ),
  );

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

  it("says how many are left beside each tracked serve, and lets more than that be added", async () => {
    servingsLeft({ [`${WHISKY}-serve-1`]: 5, [`${WHISKY}-serve-2`]: 2 });
    renderWithProviders(<Round />);
    const user = userEvent.setup();
    const whisky = await tile("Johnnie Walker Black");
    await user.click(whisky.getByRole("button", { name: /^Choose serves/ }));
    expect(await whisky.findByText("5 left")).toBeVisible();
    expect(whisky.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([
      expect.stringMatching(/^Single.*5 left/),
      expect.stringMatching(/^Double.*2 left/),
      // It has no recipe.
      expect.not.stringContaining("left"),
    ]);

    const add = whisky.getByRole("button", { name: "Add one Johnnie Walker Black, Double" });
    for (let tap = 0; tap < 3; tap++) await user.click(add);
    expect(whisky.getByRole("status", { name: /Double in the round/ })).toHaveTextContent("3");
    expect(whisky.getByText("2 left")).toBeVisible();
  });

  it("doesn't let a serve with none left be added, only taken out", async () => {
    servingsLeft({ [`${WHISKY}-serve-1`]: 1, [`${WHISKY}-serve-2`]: 0 });
    renderWithProviders(<Round start={{ [`${WHISKY}-serve-2`]: 1 }} />);
    const user = userEvent.setup();
    const whisky = await tile("Johnnie Walker Black");
    await user.click(whisky.getByRole("button", { name: /^Choose serves/ }));
    expect(await whisky.findByText("None left")).toBeVisible();
    expect(whisky.getByRole("button", { name: /^Add one .* Double$/ })).toBeDisabled();
    expect(whisky.getByRole("button", { name: /^Add one .* Single$/ })).toBeEnabled();

    await user.click(whisky.getByRole("button", { name: /^Remove one .* Double$/ }));
    expect(whisky.getByRole("status", { name: /Double in the round/ })).toHaveTextContent("0");
  });

  it("shows an item with one serve on its tile", async () => {
    servingsLeft({ "category-5-item-1-serve-1": 4, "category-5-item-2-serve-1": 0 });
    renderWithProviders(<Round />);
    const mojito = await tile("Mojito");
    const gin = await tile("Gin and tonic");
    expect(await mojito.findByText("4 left")).toBeVisible();
    expect(gin.getByText("None left")).toBeVisible();
    expect(gin.getByRole("button", { name: "Add one Gin and tonic" })).toBeDisabled();
  });

  it("offers no choice of serves when none of them is left", async () => {
    const RED = "category-8-item-1";
    servingsLeft({ [`${RED}-serve-1`]: 0, [`${RED}-serve-2`]: 0 });
    renderWithProviders(<Round />);
    const red = await tile("Rift Valley red");
    const choose = red.getByRole("button", { name: /^Choose serves/ });
    await waitFor(() => expect(choose).toBeDisabled());
    expect(red.getAllByText("None left")[0]).toBeVisible();
  });

  it("calls an item sold out, not how many are left of it", async () => {
    servingsLeft({ "category-2-item-3-serve-1": 6, "category-5-item-1-serve-1": 4 });
    renderWithProviders(<Round />);
    await screen.findByText("4 left");
    const kitfo = await tile("Kitfo");
    expect(kitfo.getByText("Sold out")).toBeVisible();
    expect(kitfo.queryByText("6 left")).not.toBeInTheDocument();
  });

  it("shows nothing while the venue does not track its stock", async () => {
    servingsLeft({ "category-5-item-1-serve-1": 0 }, false);
    const { queryClient } = renderWithProviders(<Round />);
    const mojito = await tile("Mojito");
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(mojito.getByRole("button", { name: "Add one Mojito" })).toBeEnabled();
    expect(screen.queryByText(/\bleft$/)).not.toBeInTheDocument();
  });

  it("goes on taking orders when the servings can't be read, whatever they were", async () => {
    servingsLeft({ "category-5-item-1-serve-1": 0 });
    const { queryClient } = renderWithProviders(<Round />);
    const mojito = await tile("Mojito");
    const add = mojito.getByRole("button", { name: "Add one Mojito" });
    await waitFor(() => expect(add).toBeDisabled());

    server.use(
      http.get("*/api/v1/stock/servings-left", () => HttpResponse.json(null, { status: 500 })),
    );
    await queryClient.invalidateQueries();
    await waitFor(() => expect(add).toBeEnabled());
    expect(mojito.queryByText("None left")).not.toBeInTheDocument();
  });

  it("says so when the menu cannot be loaded", async () => {
    server.use(http.get("*/api/v1/menu", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<Round />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the menu");
  });
});
