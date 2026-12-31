import { OpenFeatureTestProvider } from "@openfeature/react-sdk";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { createMenuHandlers } from "../testing/menu-api";
import { MenuWithRecipes } from "./menu-with-recipes.client";

/** What was asked of `/stock`, with its body and key. */
let asked: { method: string; path: string; body: unknown; key: string | null }[] = [];

beforeEach(() => {
  asked = [];
  server.use(
    http.all("*/api/v1/stock/*", async ({ request }) => {
      const { pathname, search } = new URL(request.url);
      asked.push({
        method: request.method,
        path: pathname.replace("/api/v1", "") + search,
        body: request.method === "PUT" ? await request.clone().json() : null,
        key: request.headers.get("idempotency-key"),
      });
      // Nothing returned: the handlers below answer.
    }),
    ...createMenuHandlers(),
  );
});

const writes = () => asked.filter(({ method }) => method === "PUT");

async function openItem(name: string, { managesRecipes = true, stock = true } = {}) {
  renderWithProviders(
    <OpenFeatureTestProvider domain="flamingo-staff" flagValueMap={{ stock }}>
      <MenuWithRecipes managesRecipes={managesRecipes} />
    </OpenFeatureTestProvider>,
  );
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Search the menu"), name);
  await user.click(screen.getByLabelText(`Edit ${name}`, { selector: "button" }));
  const panel = within(screen.getByLabelText(`Edit ${name}`, { selector: "section" }));
  const recipe = async (serve: string) =>
    within(await panel.findByLabelText(`Recipe for ${serve}`, { selector: "fieldset" }));
  return { user, panel, recipe };
}

type User = ReturnType<typeof userEvent.setup>;
type Section = ReturnType<typeof within>;

/** Adds a stock item in a new row of the recipe. */
async function addStock(user: User, recipe: Section, name: string, amount: string) {
  await waitFor(() => expect(recipe.getByText("Add stock item")).toBeEnabled());
  await user.click(recipe.getByText("Add stock item"));
  await user.selectOptions(recipe.getAllByLabelText("Stock item").at(-1)!, name);
  await user.type(recipe.getAllByLabelText(/^Amount/).at(-1)!, amount);
}

describe("a serve's recipe", () => {
  it("is set for each serve on its own, with the servings left (Single and double whisky)", async () => {
    const { user, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    const double = await recipe("Double");
    expect(single.getByText(/is not tracked/)).toBeVisible();

    await addStock(user, single, "Johnnie Walker stock", "40");
    expect(single.getByLabelText("Amount (ml)")).toHaveValue("40");
    await user.click(single.getByText("Save recipe"));
    expect(await single.findByText("Recipe saved")).toBeVisible();
    expect(single.getByText("10 servings left")).toBeVisible();

    await addStock(user, double, "Johnnie Walker stock", "80");
    await user.click(double.getByText("Save recipe"));
    expect(await double.findByText("5 servings left")).toBeVisible();
    expect(single.getByLabelText("Amount (ml)")).toHaveValue("40");
    expect(writes().map(({ body }) => body)).toEqual([
      { version: 0, components: [{ stockItemId: "stock-1", quantity: 40 }] },
      { version: 0, components: [{ stockItemId: "stock-1", quantity: 80 }] },
    ]);
    expect(writes().every(({ key }) => key)).toBe(true);
  });

  it("offers only the item's station, and is named plainly for an only serve", async () => {
    const { user, panel } = await openItem("Mojito");
    const only = within(await panel.findByLabelText("Recipe", { selector: "fieldset" }));
    await waitFor(() => expect(only.getByText("Add stock item")).toBeEnabled());
    await user.click(only.getByText("Add stock item"));
    const options = within(only.getByLabelText("Stock item")).getAllByRole("option");
    expect(options.map(({ textContent }) => textContent)).toEqual([
      "Choose…",
      "Campari stock",
      "Johnnie Walker stock",
    ]);
    expect(asked.map(({ path }) => path)).toContain("/stock/items?station=bar");
  });

  it("removes every stock item, and the serve is not tracked any more", async () => {
    const { user, recipe } = await openItem("Rift Valley red");
    const glass = await recipe("Glass");
    expect(glass.getByText("Archived")).toBeVisible();
    expect(glass.getByLabelText("Stock item")).toHaveDisplayValue("Hennessy stock (archived)");
    await user.click(glass.getByLabelText("Remove Hennessy stock"));
    await user.click(glass.getByText("Save recipe"));
    expect(await glass.findByText("Recipe saved")).toBeVisible();
    expect(glass.getByText(/is not tracked/)).toBeVisible();
    expect(glass.queryByText(/left$/)).not.toBeInTheDocument();
    expect(writes()[0]?.body).toEqual({ version: 0, components: [] });
  });

  it("saves the recipe, not the price, with Enter in an amount", async () => {
    const { user, panel, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    await addStock(user, single, "Johnnie Walker stock", "40{Enter}");
    expect(await single.findByText("Recipe saved")).toBeVisible();
    expect(panel.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("shows what is missing before it sends", async () => {
    const { user, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    await waitFor(() => expect(single.getByText("Add stock item")).toBeEnabled());
    await user.click(single.getByText("Add stock item"));
    await user.click(single.getByText("Save recipe"));
    expect(single.getByLabelText("Stock item")).toHaveAccessibleDescription(
      "Choose a stock item from the list",
    );
    expect(single.getByLabelText("Amount")).toHaveAccessibleDescription(/whole number from 1/);
    expect(writes()).toEqual([]);
  });
});

describe("a recipe the API refuses", () => {
  it("says it at the stock item it is about: archived, and chosen twice", async () => {
    const { user, recipe } = await openItem("Rift Valley red");
    const glass = await recipe("Glass");
    await addStock(user, glass, "Campari stock", "10");
    await addStock(user, glass, "Campari stock", "20");
    await user.click(glass.getByText("Save recipe"));
    await waitFor(() =>
      expect(glass.getAllByLabelText("Stock item")[0]).toHaveAccessibleDescription(
        "Hennessy stock is archived",
      ),
    );
    const [, first, second] = glass.getAllByLabelText("Stock item");
    expect(first).toBeValid();
    expect(second).toHaveAccessibleDescription("Campari stock is already in the recipe");
    expect(glass.getAllByLabelText("Amount (ml)")[2]).toHaveValue("20");
  });

  it("says when the stock item is another station's (Station mismatch)", async () => {
    const message = "Campari stock is kitchen stock; a bar drink can only use bar stock";
    server.use(
      http.put("*/api/v1/stock/recipes/:serveId", () =>
        refuseFields(422, "validation", message, { "components.0.stockItemId": message }),
      ),
    );
    const { user, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    await addStock(user, single, "Campari stock", "40");
    await user.click(single.getByText("Save recipe"));
    await waitFor(() =>
      expect(single.getByLabelText("Stock item")).toHaveAccessibleDescription(message),
    );
    expect(single.getByText("Save recipe")).toBeEnabled();
  });

  it.each([
    [refuse(409, "record_changed", "This record was already handled"), /Someone else changed/],
    [
      refuse(409, "conflict", "This serve is retired, so its recipe cannot change", {
        reason: "serve_retired",
      }),
      /This serve is retired/,
    ],
  ])("keeps what was typed after a refusal of the whole serve", async (answer, words) => {
    server.use(http.put("*/api/v1/stock/recipes/:serveId", () => answer.clone()));
    const { user, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    await addStock(user, single, "Campari stock", "40");
    await user.click(single.getByText("Save recipe"));
    expect(await single.findByText(words)).toBeVisible();
    expect(single.getByLabelText("Amount (ml)")).toHaveValue("40");
  });
});

describe("the price and the recipe of one serve", () => {
  it("are saved one after the other, whichever was typed first", async () => {
    const { user, panel, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    const price = panel.getAllByLabelText("Price (ETB)")[0]!;

    // Both are typed before either is saved, so both started from version 0.
    await user.clear(price);
    await user.type(price, "260");
    await addStock(user, single, "Johnnie Walker stock", "40");
    await user.click(single.getByText("Save recipe"));
    expect(await single.findByText("Recipe saved")).toBeVisible();
    expect(price).toHaveValue("260");

    const amount = single.getByLabelText("Amount (ml)");
    await user.clear(amount);
    await user.type(amount, "35");
    await user.click(panel.getByText("Save price"));
    expect(await panel.findByText("Saved")).toBeVisible();
    await user.click(single.getByText("Save recipe"));
    expect(await single.findByText("Recipe saved")).toBeVisible();

    // And again with nothing typed ahead.
    await user.clear(price);
    await user.type(price, "270");
    await user.click(panel.getByText("Save price"));
    expect(await panel.findByText("Saved")).toBeVisible();
    expect(panel.queryByText(/Someone else changed/)).not.toBeInTheDocument();
    expect(writes().map(({ body }) => (body as { version: number }).version)).toEqual([0, 2]);
  });

  it("are still refused when someone else changed the serve meanwhile", async () => {
    const { user, recipe } = await openItem("Johnnie Walker Black");
    const single = await recipe("Single");
    await addStock(user, single, "Johnnie Walker stock", "40");
    // Another admin's price, through the same API.
    const id = "category-7-item-1";
    await fetch(`http://localhost/api/v1/menu/items/${id}/serves/${id}-serve-1`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Single", price: 30_000, version: 0 }),
    });
    await user.click(single.getByText("Save recipe"));
    expect(await single.findByText(/Someone else changed this item/)).toBeVisible();
  });
});

describe("who sees recipes", () => {
  it.each([
    ["without the permission", { managesRecipes: false }],
    ["while stock is off", { stock: false }],
  ])("nobody %s, and nothing is asked for", async (_, access) => {
    const { user, panel } = await openItem("Mojito", access);
    const price = panel.getByLabelText("Price (ETB)");
    await user.clear(price);
    await user.type(price, "400");
    await user.click(panel.getByText("Save price"));
    expect(await panel.findByText("Saved")).toBeVisible();
    expect(panel.queryByText("Recipe")).not.toBeInTheDocument();
    expect(asked).toEqual([]);
  });

  it("someone who can't see the stock still sees and changes the recipe", async () => {
    server.use(http.get("*/api/v1/stock/items", () => refuse(403, "forbidden", "Not allowed")));
    const { user, recipe } = await openItem("Rift Valley red");
    const glass = await recipe("Glass");
    expect(await glass.findByText(/You can't see the bar's stock/)).toBeVisible();
    expect(glass.getByText("Add stock item")).toBeDisabled();
    const amount = glass.getByLabelText("Amount (ml)");
    await user.clear(amount);
    await user.type(amount, "60");
    expect(glass.getByText("Save recipe")).toBeEnabled();
  });

  it("says when a recipe can't be loaded", async () => {
    server.use(http.get("*/api/v1/stock/recipes", () => HttpResponse.json(null, { status: 403 })));
    const { panel } = await openItem("Mojito");
    expect(await panel.findByText(/Couldn't load the recipe/)).toBeVisible();
    expect(panel.getByText("Save price")).toBeVisible();
  });
});
