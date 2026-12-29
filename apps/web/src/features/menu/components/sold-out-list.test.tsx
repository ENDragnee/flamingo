import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import { createMenuHandlers } from "../testing/menu-api";
import { SoldOutList } from "./sold-out-list.client";

beforeEach(() => server.use(...createMenuHandlers()));

const row = (name: string) => within(screen.getByText(name).closest("li")!);

describe("SoldOutList", () => {
  it("lists only the items of the stations given", async () => {
    renderWithProviders(<SoldOutList stations={["kitchen"]} />);
    expect(await screen.findByText("Kitfo")).toBeVisible();
    expect(screen.queryByText("Mojito")).not.toBeInTheDocument();
    expect(screen.queryByText("Ambo water")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Only sold out · 1" })).toBeVisible();
  });

  it("marks an item sold out in place, and available again", async () => {
    renderWithProviders(<SoldOutList stations={["bar", "kitchen"]} />);
    const user = userEvent.setup();
    await screen.findByText("Doro wat");

    await user.click(row("Doro wat").getByRole("button", { name: "Mark Doro wat sold out" }));
    expect(await screen.findByText("Doro wat is sold out.")).toBeVisible();
    expect(row("Doro wat").getByText("Sold out")).toBeVisible();

    await user.click(row("Doro wat").getByRole("button", { name: "Make Doro wat available" }));
    expect(await screen.findByText("Doro wat is available again.")).toBeVisible();
    expect(row("Doro wat").queryByText("Sold out")).not.toBeInTheDocument();
  });

  it("narrows to what is sold out, and by search", async () => {
    renderWithProviders(<SoldOutList stations={["kitchen"]} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Only sold out · 1" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    await user.click(row("Kitfo").getByRole("button"));
    expect(await screen.findByText("Nothing is sold out.")).toBeVisible();

    await user.type(screen.getByRole("searchbox", { name: "Search items" }), "mojito");
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();
  });

  it("shows why an item was refused, and how it stands now", async () => {
    renderWithProviders(<SoldOutList stations={["bar"]} />);
    const user = userEvent.setup();
    // Sold out because its stock ran out, which only stock can change.
    await user.click(await screen.findByRole("button", { name: "Make Ambo water available" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ambo water: Someone else just changed this item.",
    );

    server.use(
      http.put("*/api/v1/menu/items/:id/sold-out", () => refuse(403, "forbidden", "Not allowed")),
    );
    await user.click(screen.getByRole("button", { name: "Mark Tej sold out" }));
    expect(await screen.findByText("Tej: Not allowed")).toBeVisible();
    expect(row("Tej").queryByText("Sold out")).not.toBeInTheDocument();
  });

  it("says so when the menu cannot be loaded", async () => {
    server.use(http.get("*/api/v1/menu", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<SoldOutList stations={["bar"]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the menu");
  });
});
