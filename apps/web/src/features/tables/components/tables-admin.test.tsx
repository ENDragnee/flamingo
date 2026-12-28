import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { createVenueHandlers } from "@/shared/pending-api/mocks/venue";
import { TablesAdmin } from "./tables-admin.client";

beforeEach(() => server.use(...createVenueHandlers()));

const row = (label: string) => screen.getByText(label, { selector: "th b" }).closest("tr")!;
/** The section a table is listed under. */
const sectionOf = (label: string) => row(label).closest("tbody")!.querySelector("th")!.textContent;
const waiterOf = (label: string) => screen.getByLabelText(`Waiter for ${label}`);
const sectionNames = () =>
  screen.getAllByText(/./, { selector: 'th[scope="rowgroup"]' }).map((th) => th.textContent);

async function open(button: string, panel: string) {
  renderWithProviders(<TablesAdmin />);
  const user = userEvent.setup();
  await screen.findByLabelText("Tables");
  await user.click(
    screen.queryByLabelText(button, { selector: "button" }) ?? screen.getByText(button),
  );
  return { user, panel: within(screen.getByLabelText(panel, { selector: "section" })) };
}

describe("TablesAdmin", () => {
  it("lists every table under its section, with its status and waiter", async () => {
    renderWithProviders(<TablesAdmin />);
    await screen.findByLabelText("Tables");
    expect(sectionNames()).toEqual([
      "Veranda 5 tables",
      "Lounge 4 tables",
      "Restaurant 5 tables",
      "Bar No tables yet",
    ]);
    expect(row("V2")).toHaveTextContent("Open bill");
    expect(await screen.findByLabelText("Waiter for V1")).toHaveDisplayValue("Abel Tadesse");
    expect(waiterOf("T1")).toHaveDisplayValue("Unassigned");
    expect(screen.getByText("14 tables, 60 seats")).toBeVisible();
  });

  it("says so when the tables cannot be loaded", async () => {
    server.use(http.get("*/api/v1/venue/tables", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<TablesAdmin />);
    expect(await screen.findByText(/Couldn't load the tables/)).toBeVisible();
  });
});

describe("tables", () => {
  it("adds one, and keeps the section and seats for the next", async () => {
    const { user, panel } = await open("Add table", "Add a table");
    await user.type(panel.getByLabelText("Label"), "B1");
    await user.selectOptions(panel.getByLabelText("Section"), "Bar");
    await user.type(panel.getByLabelText("Seats"), "2");
    await user.click(panel.getByText("Add table"));
    expect(await panel.findByText("Added B1.")).toBeVisible();
    expect(sectionOf("B1")).toBe("Bar 1 table");
    expect(panel.getByLabelText("Label")).toHaveValue("");
    expect(panel.getByLabelText("Seats")).toHaveValue("2");
  });

  it("refuses a label another table has, whatever its case", async () => {
    const { user, panel } = await open("Add table", "Add a table");
    await user.click(panel.getByText("Add table"));
    expect(panel.getByLabelText("Label")).toHaveAccessibleDescription("Enter a label, like V6");
    await user.type(panel.getByLabelText("Label"), "v1");
    await user.selectOptions(panel.getByLabelText("Section"), "Bar");
    await user.type(panel.getByLabelText("Seats"), "2");
    await user.click(panel.getByText("Add table"));
    await waitFor(() =>
      expect(panel.getByLabelText("Label")).toHaveAccessibleDescription(
        "Table label already exists",
      ),
    );
  });

  it("moves one to another section", async () => {
    const { user, panel } = await open("Edit V1", "Edit table V1");
    await user.selectOptions(panel.getByLabelText("Section"), "Lounge");
    await user.click(panel.getByText("Save table"));
    expect(await panel.findByText("Saved")).toBeVisible();
    expect(sectionOf("V1")).toBe("Lounge 5 tables");
  });

  it("removes a free one, after asking", async () => {
    const { user, panel } = await open("Edit V1", "Edit table V1");
    await user.click(panel.getByText("Remove"));
    await user.click(panel.getByText("Remove table V1"));
    await waitFor(() => expect(screen.queryByText("V1")).not.toBeInTheDocument());
  });

  it("offers no removal while it is in use, and says why", async () => {
    const { panel } = await open("Edit V2", "Edit table V2");
    const remove = panel.getByText("Remove");
    expect(remove).toBeDisabled();
    expect(remove).toHaveAccessibleDescription(/open bill/);
  });
});

describe("sections", () => {
  it("adds and renames one", async () => {
    const { user, panel } = await open("Sections", "Sections");
    await user.type(panel.getByLabelText("New section"), "Garden");
    await user.click(panel.getByText("Add section"));
    await user.click(await panel.findByLabelText("Edit Garden"));
    await user.type(panel.getByLabelText("Section name"), " terrace");
    await user.click(panel.getByText("Save"));
    await waitFor(() => expect(sectionNames().at(-1)).toBe("Garden terrace No tables yet"));
  });

  it("keeps one that has tables, and removes an empty one", async () => {
    const { user, panel } = await open("Sections", "Sections");
    await user.click(panel.getByLabelText("Edit Lounge"));
    await user.click(panel.getByText("Remove"));
    expect(panel.getByText("Lounge still has 4 tables. Move or remove them first.")).toBeVisible();
    await user.click(panel.getByText("Cancel"));

    await user.click(panel.getByLabelText("Edit Bar"));
    await user.click(panel.getByText("Remove"));
    await user.click(panel.getByText("Remove Bar"));
    await waitFor(() => expect(sectionNames()).toHaveLength(3));
  });

  it("reorders them in the list too", async () => {
    const { user, panel } = await open("Sections", "Sections");
    await user.click(panel.getByLabelText("Move Lounge up"));
    expect(await panel.findByText("Lounge is now 1 of 4")).toBeVisible();
    await waitFor(() => expect(sectionNames()[0]).toBe("Lounge 4 tables"));
  });
});

describe("waiters", () => {
  const start = async () => {
    renderWithProviders(<TablesAdmin />);
    await screen.findByLabelText("Waiter for T1");
    return userEvent.setup();
  };

  it("offers only active waiters, and saves the one chosen", async () => {
    const user = await start();
    expect([...waiterOf("T1").querySelectorAll("option")].map((o) => o.textContent)).toEqual([
      "Unassigned",
      "Abel Tadesse",
      "Hana Bekele",
      "Yonas Girma",
    ]);
    await user.selectOptions(waiterOf("T1"), "Yonas Girma");
    await user.selectOptions(waiterOf("V1"), "Unassigned");
    await user.click(screen.getByText("Share evenly"));
    // The panel reads the saved tables, not the choice on screen.
    const loads = within(screen.getByLabelText("Tables by waiter"));
    expect(await loads.findByText("T1")).toBeVisible();
    expect(await loads.findByText("V1, T2, T3, T4, T5")).toBeVisible();
  });

  it("keeps the last of two quick changes to one table", async () => {
    const user = await start();
    await user.selectOptions(waiterOf("T1"), "Yonas Girma");
    await user.selectOptions(waiterOf("T1"), "Hana Bekele");
    await user.click(screen.getByText("Share evenly"));
    const loads = within(screen.getByLabelText("Tables by waiter"));
    expect(await loads.findByText("L1, L2, L3, L4, T1")).toBeVisible();
    expect(waiterOf("T1")).toHaveDisplayValue("Hana Bekele");
    expect(screen.queryByText(/Someone else changed/)).not.toBeInTheDocument();
  });

  it("puts the old waiter back and says why when the choice is refused", async () => {
    server.use(
      http.put("*/api/v1/venue/tables/:id/waiter", () =>
        HttpResponse.json(
          { error: { code: "conflict", message: "Choose an active waiter" } },
          { status: 409 },
        ),
      ),
    );
    const user = await start();
    await user.selectOptions(waiterOf("V1"), "Hana Bekele");
    expect(await screen.findByText("Choose an active waiter")).toBeVisible();
    expect(waiterOf("V1")).toHaveDisplayValue("Abel Tadesse");
  });

  it("shares every table in blocks of neighbours", async () => {
    const user = await start();
    await user.click(screen.getByText("Share evenly"));
    expect(
      screen.getByText(/14 tables between 3 active waiters: 4 or 5 tables each/),
    ).toBeVisible();
    await user.click(screen.getByText("Share tables"));
    expect(await screen.findByText("Tables shared")).toBeVisible();
    const loads = within(screen.getByLabelText("Tables by waiter"));
    expect(loads.getByText("V1, V2, V3, V4, V5")).toBeVisible();
    expect(loads.getByText("L1, L2, L3, L4, T1")).toBeVisible();
    expect(loads.getByText("T2, T3, T4, T5")).toBeVisible();
    expect(loads.queryByText("Unassigned")).not.toBeInTheDocument();
  });

  it("can't share with no active waiters", async () => {
    server.use(...createVenueHandlers([]));
    const user = await start();
    await user.click(screen.getByText("Share evenly"));
    expect(screen.getByText(/There are no active waiters/)).toBeVisible();
    expect(screen.getByText("Share tables")).toBeDisabled();
  });

  it("still shows the floor when the waiters cannot be loaded", async () => {
    server.use(http.get("*/api/v1/staff", () => HttpResponse.json(null, { status: 403 })));
    renderWithProviders(<TablesAdmin />);
    expect(await screen.findByText(/Couldn't load the waiters/)).toBeVisible();
    expect(row("V1")).toHaveTextContent("Abel Tadesse");
    expect(screen.queryByText("Share evenly")).not.toBeInTheDocument();
  });
});
