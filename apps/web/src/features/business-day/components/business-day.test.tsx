import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { refuseFields } from "@/shared/testing/refusals";
import { createDayHandlers, OPEN_DAY } from "../testing/day-api";
import { BusinessDay } from "./business-day.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const float = () => screen.findByRole("textbox", { name: "Opening float (ETB)" });
const openButton = () => screen.getByRole("button", { name: "Open the day" });

describe("BusinessDay", () => {
  it("opens the day with the float typed, then shows it", async () => {
    server.use(...createDayHandlers().handlers);
    renderWithProviders(<BusinessDay canClose={false} />);
    const user = userEvent.setup();
    await user.type(await float(), "1,500.50");
    await user.click(openButton());

    expect(await screen.findByText("The day is open")).toBeVisible();
    expect(screen.getByText("1,500.50 ETB")).toBeVisible();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("asks for the float before sending", async () => {
    server.use(...createDayHandlers().handlers);
    renderWithProviders(<BusinessDay canClose={false} />);
    const user = userEvent.setup();
    const input = await float();
    await user.click(openButton());
    expect(input).toHaveAccessibleDescription(/or 0 if it is empty/);
    expect(input).toHaveFocus();

    await user.type(input, "0");
    expect(input).toHaveAccessibleDescription("");
    await user.click(openButton());
    expect(await screen.findByText("0.00 ETB")).toBeVisible();
  });

  it("shows what the server says about the float beside it", async () => {
    server.use(
      http.post("*/api/v1/day", () =>
        refuseFields(422, "validation", "Some fields are not valid", {
          openingFloat: "Enter a smaller float",
        }),
      ),
      ...createDayHandlers().handlers,
    );
    renderWithProviders(<BusinessDay canClose={false} />);
    const user = userEvent.setup();
    await user.type(await float(), "99999999999");
    await user.click(openButton());
    await waitFor(async () =>
      expect(await float()).toHaveAccessibleDescription("Enter a smaller float"),
    );
    expect(screen.getByRole("textbox")).toHaveValue("99999999999");
  });

  it("says that another cashier was first, and shows their day", async () => {
    const { handlers, openElsewhere } = createDayHandlers();
    server.use(...handlers);
    renderWithProviders(<BusinessDay canClose={false} />);
    const user = userEvent.setup();
    await user.type(await float(), "900");
    openElsewhere();
    await user.click(openButton());

    expect(await screen.findByText("2,000.50 ETB")).toBeVisible();
    expect(screen.getByText(/Tuesday 29 December, opened at .* by Meron Cashier/)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The day is already open. The float you entered was not saved.",
    );
  });

  it("shows a day that is open already, without the form", async () => {
    server.use(...createDayHandlers(OPEN_DAY).handlers);
    renderWithProviders(<BusinessDay canClose={false} />);
    expect(await screen.findByText("The day is open")).toBeVisible();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("says so when the day cannot be read", async () => {
    server.use(
      ...createDayHandlers().handlers.slice(1),
      http.get("*/api/v1/day", () => HttpResponse.json(null, { status: 500 })),
    );
    renderWithProviders(<BusinessDay canClose={false} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't check whether");
  });
});
