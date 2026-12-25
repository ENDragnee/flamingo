import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { createEvent, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { createMenuHandlers } from "@/shared/pending-api/mocks/menu";
import { MenuAdmin } from "./menu-admin.client";

// No items: redrawing their table on each key press is slow in jsdom.
beforeEach(() =>
  server.use(
    http.get("*/api/v1/menu/items", () => HttpResponse.json({ data: [] })),
    ...createMenuHandlers(),
  ),
);

async function openPanel() {
  renderWithProviders(<MenuAdmin />);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Categories", { selector: "button" }));
  const panel = within(screen.getByLabelText("Categories", { selector: "section" }));
  const names = () => panel.getAllByText(/./, { selector: "li b" }).map((b) => b.textContent);
  return { user, panel, names };
}

/** The category buttons above the list follow the same order. */
const chips = () =>
  [
    ...screen
      .getByText("Category", { selector: "legend" })
      .closest("fieldset")!
      .querySelectorAll("button"),
  ].map((button) => button.textContent);

function drag(from: HTMLElement, to: HTMLElement) {
  const dataTransfer = { setData: () => {}, effectAllowed: "" };
  fireEvent.dragStart(from, { dataTransfer });
  const over = createEvent.dragOver(to, { dataTransfer });
  fireEvent(to, over);
  const accepted = over.defaultPrevented;
  if (accepted) fireEvent.drop(to, { dataTransfer });
  fireEvent.dragEnd(from, { dataTransfer });
  return accepted;
}

describe("CategoryPanel", () => {
  it("adds a category inside another, and offers it to items at once", async () => {
    const { user, panel, names } = await openPanel();
    const form = within(panel.getByLabelText("Add a category"));
    await user.type(form.getByLabelText("Category name"), "Whisky");
    await user.selectOptions(form.getByLabelText("Inside"), "Alcohol drinks");
    await user.click(form.getByText("Add category"));
    expect(await form.findByText("Added Whisky.")).toBeVisible();
    expect(names().slice(3, 9)).toEqual([
      "Alcohol drinks",
      "Cocktails",
      "Beer",
      "Spirits",
      "Wine and tej",
      "Whisky",
    ]);
    expect(chips()).toContain("Whisky");
  });

  it("refuses an empty name, and a name already used", async () => {
    const { user, panel } = await openPanel();
    const form = within(panel.getByLabelText("Add a category"));
    await user.click(form.getByText("Add category"));
    expect(form.getByLabelText("Category name")).toHaveAccessibleDescription("Enter a name");
    await user.type(form.getByLabelText("Category name"), "beer");
    await user.click(form.getByText("Add category"));
    await expect
      .poll(() => form.getByLabelText("Category name").getAttribute("aria-invalid"))
      .toBe("true");
  });

  it("renames one, and moves it out to the top level", async () => {
    const { user, panel, names } = await openPanel();
    await user.click(panel.getByLabelText("Edit Beer"));
    const form = within(panel.getByLabelText("Edit Beer", { selector: "form" }));
    await user.clear(form.getByLabelText("Category name"));
    await user.type(form.getByLabelText("Category name"), "Beers");
    await user.selectOptions(form.getByLabelText("Inside"), "Nothing (top level)");
    await user.click(form.getByText("Save"));
    expect(await panel.findByLabelText("Edit Beers")).toBeVisible();
    expect(names().at(-1)).toBe("Beers");
  });

  it("keeps a category that has its own at the top level", async () => {
    const { user, panel } = await openPanel();
    await user.click(panel.getByLabelText("Edit Alcohol drinks"));
    const form = within(panel.getByLabelText("Edit Alcohol drinks", { selector: "form" }));
    expect(form.getByText(/stays at the top level/)).toBeVisible();
    expect(form.queryByLabelText("Inside")).not.toBeInTheDocument();
  });

  it("reorders with the arrows, everywhere on the screen", async () => {
    const { user, panel } = await openPanel();
    expect(panel.getByLabelText("Move Breakfast up")).toBeDisabled();
    await user.click(panel.getByLabelText("Move Mains up"));
    expect(await panel.findByText("Mains is now 1 of 6")).toBeVisible();
    await expect.poll(() => chips().slice(0, 3)).toEqual(["All", "Mains", "Breakfast"]);
  });

  it("reorders by dragging, only among categories with the same parent", async () => {
    const { panel, names } = await openPanel();
    const row = (name: string) => panel.getByText(name, { selector: "li b" }).closest("div")!;
    expect(drag(row("Spirits"), row("Cocktails"))).toBe(true);
    await expect.poll(() => names().slice(4, 7)).toEqual(["Spirits", "Cocktails", "Beer"]);
    expect(drag(row("Spirits"), row("Mains"))).toBe(false);
  });

  it("goes back to the saved order when a move is refused", async () => {
    server.use(
      http.put("*/api/v1/menu/categories/order", () =>
        HttpResponse.json(
          { error: { code: "record_changed", message: "This record was already handled" } },
          { status: 409 },
        ),
      ),
    );
    const { user, panel, names } = await openPanel();
    await user.click(panel.getByLabelText("Move Mains up"));
    expect(await panel.findByText(/Someone else changed the categories/)).toBeVisible();
    expect(names()[0]).toBe("Breakfast");
  });
});
