import type { StockItem } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changed, refuse } from "@/shared/testing/refusals";
import { createStockBook, stockOf } from "../testing/stock-api";
import { StockList } from "./stock-list.client";

vi.mock("next/navigation", () => import("../testing/address"));
beforeEach(() => window.history.replaceState(null, "", "/stock"));

const ADMIN = {
  wasteStations: ["bar", "kitchen"],
  receives: true,
  counts: true,
  manages: true,
} as const;

async function show(items: StockItem[]) {
  const book = createStockBook(items);
  server.use(...book.handlers);
  renderWithProviders(
    <StockList stations={["bar", "kitchen"]} may={ADMIN} timeZone="Africa/Addis_Ababa" />,
  );
  await waitFor(() => expect(document.querySelector(".animate-pulse")).toBeNull());
  return { ...book, user: userEvent.setup() };
}

const card = (name: string) => within(screen.getByRole("article", { name }));
const cards = () =>
  screen.queryAllByRole("article").map((one) => one.querySelector("h2")?.textContent);
const sheet = () => within(screen.getByRole("dialog"));
const press = (name: string) => sheet().getByRole("button", { name });
/** A text field, or one with suggestions, by its label. */
const field = (label: string) => sheet().getByLabelText(label);
const pick = (name: string) => sheet().getByRole("radio", { name });
/** Opens the item's sheet from its card. */
const openItem = async (name: string, user: ReturnType<typeof userEvent.setup>) => {
  await user.click(card(name).getByRole("link", { name }));
  await waitFor(() => expect(sheet().getByText(/Nothing has gone in or out/)).toBeVisible());
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

const CAMPARI = stockOf("Campari", { version: 3 });
const HENNESSY = stockOf("Hennessy VS", {
  archivedAt: "2026-12-01T09:00:00.000Z",
  onHand: 1_160,
  packs: { whole: 1, rest: 410 },
  version: 7,
});

describe("Add item", () => {
  it("adds a spirit with nothing on hand, and shows it whatever was chosen before", async () => {
    const { user, sent } = await show([CAMPARI, stockOf("Oil", { station: "kitchen" })]);
    await user.click(screen.getByRole("button", { name: "Kitchen" }));
    await user.type(screen.getByRole("searchbox"), "oil");
    await user.click(screen.getByRole("button", { name: "Add item" }));
    expect(pick("Kitchen")).toBeChecked();
    await user.type(field("Name"), "Johnnie Walker Black");
    await user.click(pick("Bar"));
    await user.click(pick("ml"));
    await user.type(field("Pack (optional)"), "bottle");
    await user.type(field("Pack size (ml)"), "750");
    await user.type(field("Low at (ml)"), "1,500");
    await user.click(press("Add item"));
    await closed();
    expect(sent).toMatchObject([
      {
        what: "create",
        body: { name: "Johnnie Walker Black", station: "bar", packSize: 750, lowAt: 1_500 },
      },
    ]);
    const whisky = card("Johnnie Walker Black");
    expect(whisky.getByText("0 ml")).toBeVisible();
    expect(whisky.getByText("Never counted")).toBeVisible();
    expect(whisky.getByText("Added")).toBeVisible();
    expect(cards()).toContain("Campari");
  });

  it("says what is missing, at the first field", async () => {
    const { user, sent } = await show([CAMPARI]);
    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.click(press("Add item"));
    expect(field("Name")).toHaveFocus();
    expect(sheet().getByText("Enter a name")).toBeVisible();
    expect(sheet().getByText("Choose ml, g or piece")).toBeVisible();
    expect(sent).toEqual([]);
  });

  it("adds a draft beer with its loss, which its card names (Draft beer with line loss)", async () => {
    const { user, sent } = await show([CAMPARI]);
    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.type(field("Name"), "Habesha draft");
    await user.click(pick("ml"));
    await user.type(field("Pack (optional)"), "keg");
    await user.type(field("Pack size (ml)"), "50,000");
    await user.type(field("Line loss (%)"), "12");
    await user.click(press("Add item"));
    await closed();
    expect(sent).toMatchObject([{ what: "create", body: { packSize: 50_000, lossPercent: 12 } }]);
    expect(card("Habesha draft").getByText("12% line loss")).toBeVisible();
  });

  it.each([
    ["Duplicate name", false, "There is already a stock item named Hennessy VS"],
    [
      "Duplicate of an archived item",
      true,
      "There is already a stock item named Hennessy VS. It is archived: restore it instead",
    ],
  ])("says when another item has the name (%s)", async (_scenario, archived, message) => {
    const { user, refusals } = await show([CAMPARI]);
    refusals.push(() => refuse(409, "conflict", message, { reason: "name_taken", archived }));
    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.type(field("Name"), "hennessy vs");
    await user.click(pick("ml"));
    await user.click(press("Add item"));
    expect(await sheet().findByText(message)).toBeVisible();
    expect(field("Name")).toHaveAccessibleDescription(message);
    expect(field("Name")).toHaveValue("hennessy vs");
  });

  it("adds it once when the first answer was lost", async () => {
    const { user, sent, refusals } = await show([CAMPARI]);
    refusals.push(() => HttpResponse.error());
    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.type(field("Name"), "Gin");
    await user.click(pick("ml"));
    await user.click(press("Add item"));
    expect(await sheet().findByText(/Can't reach the server/)).toBeVisible();
    await user.click(press("Add item"));
    await closed();
    expect(sent[1]).toEqual(sent[0]);
  });
});

describe("Edit", () => {
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await openItem("Campari", user);
    await user.click(press("Edit"));
  };

  it("sends only what changed", async () => {
    const { user, sent } = await show([CAMPARI]);
    await open(user);
    expect(press("Save")).toBeDisabled();
    await user.clear(field("Low at (ml)"));
    await user.type(field("Low at (ml)"), "900");
    await user.click(press("Save"));
    // The same sheet shows the item again, as it is now.
    expect(await sheet().findByText("Saved")).toHaveFocus();
    expect(sheet().getByText("900 ml")).toBeVisible();
    expect(sent.map(({ body }) => body)).toEqual([{ version: 3, lowAt: 900 }]);
    await user.click(press("Close"));
    await closed();
    expect(card("Campari").getByText("Saved")).toBeVisible();
  });

  it("keeps what was typed when someone else changed the item, and saves over it when told to", async () => {
    const { user, sent, change } = await show([CAMPARI]);
    await open(user);
    await user.clear(field("Low at (ml)"));
    await user.type(field("Low at (ml)"), "900");
    change("Campari", { lowAt: 1_000, category: "Aperitifs", version: 4 });
    await user.click(press("Save"));
    expect(
      await sheet().findByText(/changed or counted this item.*It now has low-stock level 1000\./),
    ).toBeVisible();
    expect(field("Low at (ml)")).toHaveValue("900");
    expect(field("Category (optional)")).toHaveValue("Aperitifs");
    await user.click(press("Save"));
    expect(await sheet().findByText("Saved")).toBeVisible();
    // Their category is not touched.
    expect(sent[1]!.body).toEqual({ version: 4, lowAt: 900 });
  });

  it("says when someone else archived it, and keeps the form", async () => {
    const { user, refusals, change } = await show([CAMPARI]);
    await open(user);
    await user.type(field("Name"), " Bitter");
    refusals.push(() => {
      change("Campari", { archivedAt: "2026-12-31T09:00:00.000Z", version: 4 });
      return changed();
    });
    await user.click(press("Save"));
    expect(await sheet().findByText(/Someone else archived this item meanwhile/)).toBeVisible();
    expect(field("Name")).toHaveValue("Campari Bitter");
    // The same sheet has "Restore".
    await user.click(press("Cancel"));
    expect(press("Restore")).toBeVisible();
  });

  it("goes back to the item on Cancel, with the focus where it was", async () => {
    const { user } = await show([CAMPARI]);
    await open(user);
    expect(screen.getByRole("dialog", { name: "Edit Campari" })).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await user.click(press("Cancel"));
    expect(press("Edit")).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Campari" })).toBeVisible();
  });

  it("keeps what was typed when stock is switched off meanwhile", async () => {
    const { user, refusals } = await show([CAMPARI]);
    await open(user);
    await user.type(field("Name"), " Bitter");
    refusals.push(() => {
      server.use(
        http.get("*/api/v1/stock/items", () => refuse(403, "forbidden", "No")),
        http.get("*/api/v1/stock/items/:id", () => refuse(403, "forbidden", "No")),
      );
      return refuse(403, "forbidden", "No");
    });
    await user.click(press("Save"));
    expect(await sheet().findByText(/so nothing was saved. Stock is switched off/)).toBeVisible();
    await waitFor(() => expect(press("Save")).toBeEnabled());
    expect(field("Name")).toHaveValue("Campari Bitter");
    // Nothing of the item is left once the form is.
    await user.click(press("Cancel"));
    expect(sheet().getByText(/You can't see the stock/)).toBeVisible();
    expect(sheet().queryByText("On hand")).toBeNull();
  });

  it("says why the unit can't change", async () => {
    const { user, refusals } = await show([CAMPARI]);
    const message = "The station and unit cannot change once the item has stock or is in a recipe";
    refusals.push(() => refuse(409, "conflict", message, { reason: "in_use" }));
    await open(user);
    await user.click(pick("g"));
    await user.click(press("Save"));
    expect(await sheet().findByText(message)).toHaveRole("alert");
  });
});

describe("Archive and Restore", () => {
  it("names the serves that use the item (Archive an item still in a recipe)", async () => {
    const { user, refusals } = await show([CAMPARI]);
    refusals.push(() =>
      refuse(409, "conflict", "Remove it from these recipes first: Negroni", {
        reason: "in_recipes",
        serves: [{ itemName: "Negroni", serveName: "Regular" }],
      }),
    );
    await openItem("Campari", user);
    await user.click(press("Archive"));
    await user.click(press("Archive this item"));
    expect(await sheet().findByText("Remove it from these recipes first: Negroni")).toBeVisible();
    await user.click(press("Close"));
    await closed();
    expect(cards()).toEqual(["Campari"]);
  });

  it("takes the item off the list, and says so where its card was", async () => {
    const { user, sent } = await show([CAMPARI, stockOf("Gin")]);
    await openItem("Campari", user);
    await user.click(press("Archive"));
    await user.click(press("Archive this item"));
    await waitFor(() => expect(press("Restore")).toBeVisible());
    expect(
      sheet().getByText(/This item is archived, so it is not on the stock list/),
    ).toBeVisible();
    await user.click(press("Close"));
    await closed();
    expect(sent).toMatchObject([{ what: "archive", body: { version: 3 } }]);
    expect(cards()).toEqual(["Gin"]);
    await waitFor(() => expect(screen.getByText("Campari: Archived")).toHaveFocus());
  });

  it("restores an item with the amount it had (Restore an archived item)", async () => {
    const { user, sent } = await show([CAMPARI, HENNESSY]);
    expect(cards()).toEqual(["Campari"]);
    await user.click(screen.getByRole("button", { name: "Archived items" }));
    expect(await screen.findByRole("article", { name: "Hennessy VS" })).toBeVisible();
    expect(cards()).toEqual(["Hennessy VS"]);
    expect(card("Hennessy VS").getByText("Archived")).toBeVisible();
    expect(card("Hennessy VS").queryByRole("button")).toBeNull();
    await openItem("Hennessy VS", user);
    await user.click(press("Restore"));
    expect(await sheet().findByText("Restored")).toHaveFocus();
    expect(await sheet().findByRole("button", { name: "Archive" })).toBeVisible();
    await user.click(press("Close"));
    await closed();
    await waitFor(() => expect(screen.getByText("Hennessy VS: Restored")).toHaveFocus());
    expect(sent).toMatchObject([{ what: "restore", body: { version: 7 } }]);
    expect(screen.getByText("Nothing is archived here.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Archived items" }));
    expect(card("Hennessy VS").getByText("1 bottle + 410 ml")).toBeVisible();
  });
});
