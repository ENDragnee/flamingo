import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { createMenuHandlers } from "@/shared/pending-api/mocks/menu";
import { MenuAdmin } from "./menu-admin.client";

beforeEach(() => server.use(...createMenuHandlers()));

const row = (name: string) => screen.getByText(name, { selector: "b" }).closest("tr")!;

/** Opens a form over a list narrowed by `search`, which keeps the table small and quick. */
async function open(button: string, panel: string, search: string) {
  renderWithProviders(<MenuAdmin />);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Search the menu"), search);
  await user.click(screen.getByLabelText(button, { selector: "button" }));
  return { user, panel: within(screen.getByLabelText(panel, { selector: "section" })) };
}

async function openAdd(search: string) {
  renderWithProviders(<MenuAdmin />);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Search the menu"), search);
  await user.click(screen.getByText("Add item"));
  return { user, panel: within(screen.getByLabelText("Add an item")) };
}

describe("adding an item", () => {
  it("flags what is missing before sending", async () => {
    const { user, panel } = await openAdd("negroni");
    await user.type(panel.getByLabelText("Name"), "Negroni");
    await user.click(panel.getByText("Add item"));
    expect(panel.getByLabelText("Prepared at")).toHaveAccessibleDescription(
      "Choose who prepares it",
    );
    expect(panel.getByLabelText("Category")).toBeInvalid();
    expect(panel.getByLabelText("Price (ETB)")).toHaveAccessibleDescription("Enter a price");
  });

  it("adds it to the list, and keeps the category and station for the next", async () => {
    const { user, panel } = await openAdd("negroni");
    await user.type(panel.getByLabelText("Name"), "Negroni");
    await user.selectOptions(panel.getByLabelText("Category"), "Alcohol drinks › Cocktails");
    await user.selectOptions(panel.getByLabelText("Prepared at"), "Bar");
    await user.type(panel.getByLabelText("Price (ETB)"), "350.5");
    await user.click(panel.getByText("Add item"));

    expect(await panel.findByText("Added Negroni.")).toBeVisible();
    expect(row("Negroni")).toHaveTextContent("350.50 ETB");
    expect(panel.getByLabelText("Name")).toHaveValue("");
    expect(panel.getByLabelText("Prepared at")).toHaveValue("bar");
  });

  it("shows a name the category already has beside the name", async () => {
    const { user, panel } = await openAdd("mojito");
    await user.type(panel.getByLabelText("Name"), "mojito");
    await user.selectOptions(panel.getByLabelText("Category"), "Alcohol drinks › Cocktails");
    await user.selectOptions(panel.getByLabelText("Prepared at"), "Bar");
    await user.type(panel.getByLabelText("Price (ETB)"), "350");
    await user.click(panel.getByText("Add item"));
    await expect.poll(() => panel.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
  });
});

describe("editing an item", () => {
  it("changes a price", async () => {
    const { user, panel } = await open("Edit Mojito", "Edit Mojito", "mojito");
    const price = panel.getByLabelText("Price (ETB)");
    expect(price).toHaveValue("380");
    await user.clear(price);
    await user.type(price, "400");
    await user.click(panel.getByText("Save price"));
    expect(await panel.findByText("Saved")).toBeVisible();
    expect(row("Mojito")).toHaveTextContent("400.00 ETB");
  });

  it("adds, moves and removes serves", async () => {
    const { user, panel } = await open("Edit Rift Valley red", "Edit Rift Valley red", "rift");
    await user.click(panel.getByText("Add another serve"));
    await user.type(panel.getAllByLabelText("Serve")[2]!, "Carafe");
    await user.type(panel.getAllByLabelText("Price (ETB)")[2]!, "700");
    await user.click(panel.getByLabelText("Move Carafe up"));
    await user.click(panel.getByLabelText("Remove Bottle"));
    await user.click(panel.getByText("Save price"));
    expect(await panel.findByText("Saved")).toBeVisible();
    expect(row("Rift Valley red")).toHaveTextContent("Glass280.00 ETBCarafe700.00 ETB");
  });

  it("says when someone else changed the item first", async () => {
    server.use(
      http.patch("*/api/v1/menu/items/:id", () =>
        HttpResponse.json(
          { error: { code: "record_changed", message: "This record was already handled" } },
          { status: 409 },
        ),
      ),
    );
    const { user, panel } = await open("Edit Mojito", "Edit Mojito", "mojito");
    await user.type(panel.getByLabelText("Name"), " 2");
    await user.click(panel.getByText("Save details"));
    expect(await panel.findByText(/Someone else changed this item/)).toBeVisible();
  });
});

describe("listing an item", () => {
  it("marks it sold out and available again", async () => {
    const { user, panel } = await open("Edit Areke", "Edit Areke", "areke");
    await user.click(panel.getByText("Mark sold out"));
    expect(await panel.findByText("Mark available")).toBeVisible();
    expect(row("Areke")).toHaveTextContent("Sold out");
  });

  it("deletes an item never sold, after asking", async () => {
    const { user, panel } = await open("Edit Areke", "Edit Areke", "areke");
    await user.click(panel.getByText("Delete"));
    await user.click(panel.getByText("Delete Areke for good"));
    expect(await screen.findByText("Nothing matches that search.")).toBeVisible();
  });

  it("offers to hide an item that has been on a bill", async () => {
    const { user, panel } = await open("Edit Mojito", "Edit Mojito", "mojito");
    await user.click(panel.getByText("Delete"));
    await user.click(panel.getByText("Delete Mojito for good"));
    expect(await panel.findByText(/been on a bill.*Hide it from the menu instead/)).toBeVisible();
    await user.click(panel.getByText("Hide from menu"));
    expect(await panel.findByText("Show on menu")).toBeVisible();
    expect(row("Mojito")).toHaveTextContent("Hidden");
  });
});
