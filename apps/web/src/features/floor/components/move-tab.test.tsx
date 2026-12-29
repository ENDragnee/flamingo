import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { ABEL, boardTable, createFloorHandlers, ME, tabNamed } from "../testing/floor-api";
import { OpenTabs } from "./open-tabs.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const seated = { id: "bill-9", owner: ABEL, total: 0, status: "seated" as const };
const TABLES = [
  boardTable("L1", { bill: seated }),
  boardTable("L2"),
  boardTable("L3", { waiter: ME, seats: 1 }),
  boardTable("L4", { waiter: ABEL }),
];

function show(floor: Parameters<typeof createFloorHandlers>[0] = {}, canOpen = true) {
  const api = createFloorHandlers({ tables: TABLES, tabs: [tabNamed("Yonas")], ...floor });
  server.use(...api.handlers);
  renderWithProviders(<OpenTabs staffId={ME.id} canOpen={canOpen} />);
  return { ...api, user: userEvent.setup() };
}

const button = (name: string) => screen.findByRole("button", { name });
const options = () =>
  screen
    .getAllByRole("option")
    .slice(1)
    .map((option) => option.textContent);

/** Opens the picker for Yonas and chooses `label`. */
async function pick(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(await button("Move to a table Yonas"));
  await user.selectOptions(await screen.findByLabelText("Table"), `table-${label}`);
}

describe("moving a tab", () => {
  it("offers only the free tables that are unassigned or their own", async () => {
    const { user } = show();
    await user.click(await button("Move to a table Yonas"));
    await screen.findByLabelText("Table");
    expect(options()).toEqual(["L2 · 4 seats", "L3 · 1 seat"]);
    expect(
      within(screen.getByRole("group", { name: "Lounge" })).getAllByRole("option"),
    ).toHaveLength(2);
  });

  it("moves the tab, which leaves the list", async () => {
    const { user, received } = show();
    await pick(user, "L2");
    await user.dblClick(await button("Move"));
    expect(await screen.findByText("Yonas is now at L2.")).toBeVisible();
    expect(await screen.findByText("No tabs are open.")).toBeVisible();
    expect(received).toEqual(["POST /tabs/tab-Yonas/move table-L2"]);
  });

  it("shows that the table was just taken, and lets them pick another", async () => {
    const { user, elsewhere } = show();
    await pick(user, "L2");
    elsewhere.change("L2", { bill: seated });
    await user.click(await button("Move"));
    expect(await screen.findByText("That table already has a bill")).toBeVisible();
    await waitFor(() => expect(options()).toEqual(["L3 · 1 seat"]));
    expect(screen.getByLabelText("Table")).toHaveValue("");

    await user.selectOptions(screen.getByLabelText("Table"), "table-L3");
    expect(screen.queryByText("That table already has a bill")).not.toBeInTheDocument();
    await user.click(await button("Move"));
    expect(await screen.findByText("Yonas is now at L3.")).toBeVisible();
  });

  it("asks for a table before sending anything", async () => {
    const { user, received } = show();
    await user.click(await button("Move to a table Yonas"));
    await user.click(await button("Move"));
    expect(await screen.findByText("Choose a table", { selector: "p" })).toBeVisible();
    expect(received).toEqual([]);
  });

  it("offers no move to someone who may not open tabs", async () => {
    show({}, false);
    expect(await screen.findByRole("article")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Move/ })).not.toBeInTheDocument();
  });

  it("offers no move on anyone else's tab", async () => {
    show({ tabs: [tabNamed("Marta", { owner: ABEL })] });
    expect(await screen.findByRole("article")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Move/ })).not.toBeInTheDocument();
  });

  it("says when no table is free, and goes back to the button on Cancel", async () => {
    const { user } = show({ tables: [boardTable("L1", { bill: seated })] });
    await user.click(await button("Move to a table Yonas"));
    expect(await screen.findByText("No free table you may use.")).toBeVisible();
    await user.click(await button("Cancel"));
    expect(await button("Move to a table Yonas")).toHaveFocus();
  });

  it("finds out whether a move that got no answer was made", async () => {
    const { user, elsewhere } = show();
    await pick(user, "L2");
    server.use(
      http.post(
        "*/api/v1/tabs/:id/move",
        () => {
          elsewhere.change("L2", { bill: { ...seated, id: "tab-Yonas" } });
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await button("Move"));
    expect(await screen.findByText("Yonas is now at L2.")).toBeVisible();
  });

  it("says above the list when the tab was already closed", async () => {
    const { user } = show();
    await pick(user, "L2");
    server.use(
      http.post("*/api/v1/tabs/:id/move", () =>
        HttpResponse.json(
          { error: { code: "record_changed", message: "This record was already handled" } },
          { status: 409 },
        ),
      ),
    );
    await user.click(await button("Move"));
    expect(await screen.findByText("Yonas: This tab was already moved or closed.")).toBeVisible();
  });
});
