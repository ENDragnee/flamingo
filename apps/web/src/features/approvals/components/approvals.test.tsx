import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { refuseFields } from "@/shared/testing/refusals";
import { createApprovalHandlers, roundItem, waitingRound } from "../testing/approvals-api";
import { Approvals } from "./approvals.client";

const tibs = roundItem({
  id: "line-2",
  itemName: "Tibs",
  station: "kitchen",
  unitPrice: 45_000,
  quantity: 1,
  note: "No chilli",
});
const table2 = waitingRound("round-1", "Table 2", [roundItem(), tibs]);
const yonas = waitingRound("round-2", "Yonas");

function show(waiting = [table2, yonas]) {
  const api = createApprovalHandlers(waiting);
  server.use(...api.handlers);
  renderWithProviders(<Approvals />);
  return { ...api, user: userEvent.setup() };
}

const card = (label: string) => screen.findByRole("article", { name: label });
const approve = (label: string) =>
  screen.findByRole("button", { name: `Approve ${label}, round 1` });
const reject = (label: string) => screen.findByRole("button", { name: `Reject ${label}, round 1` });

describe("Approvals", () => {
  it("lists the rounds as the server orders them, with owner, lines and subtotal", async () => {
    show();
    const first = await card("Table 2");
    expect(screen.getAllByRole("article")).toEqual([first, await card("Yonas")]);
    expect(screen.getByText("2 waiting")).toBeVisible();
    expect(first).toHaveTextContent("Hana Girma · 5 min ago");
    expect(first).toHaveTextContent("2× St. George240.00 ETB");
    expect(first).toHaveTextContent("1× TibsNo chilli450.00 ETB");
    expect(first).toHaveTextContent("Subtotal690.00 ETB");
    expect(first).toHaveTextContent("Goes to the bar and the kitchen.");
  });

  it("approves a round in one tap", async () => {
    const { user, received } = show();
    await user.click(await approve("Table 2"));
    expect(
      await screen.findByText("Table 2, round 1: approved and sent to the bar and the kitchen."),
    ).toBeVisible();
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(1));
    expect(received).toEqual([{ id: "round-1", decision: "approve", key: expect.any(String) }]);
  });

  it("asks for a reason, and for a note with Other, before sending", async () => {
    const { user, received } = show();
    await user.click(await reject("Yonas"));
    const form = within(screen.getByRole("form", { name: "Reject the round" }));
    expect(form.getByRole("radio", { name: "Item unavailable" })).toHaveFocus();

    await user.click(form.getByRole("button", { name: "Reject round" }));
    expect(form.getByText("Choose a reason")).toBeVisible();

    await user.click(form.getByRole("radio", { name: "Other" }));
    expect(form.queryByText("Choose a reason")).not.toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "Reject round" }));
    const note = form.getByRole("textbox", { name: "Note" });
    expect(note).toHaveAccessibleDescription("Say what is wrong");
    expect(note).toHaveFocus();
    expect(received).toEqual([]);

    await user.type(note, "Guest left");
    await user.click(form.getByRole("button", { name: "Reject round" }));
    expect(await screen.findByText("Yonas, round 1: sent back to Hana Girma.")).toBeVisible();
    expect(received).toEqual([
      {
        id: "round-2",
        decision: { reason: "other", note: "Guest left" },
        key: expect.any(String),
      },
    ]);
  });

  it("goes back to the two decisions on Cancel", async () => {
    const { user, received } = show();
    await user.click(await reject("Yonas"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await reject("Yonas")).toHaveFocus();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(received).toEqual([]);
  });

  it("says that another cashier was first, and drops the round", async () => {
    const { user, decideElsewhere } = show();
    const button = await approve("Table 2");
    decideElsewhere("round-1");
    await user.click(button);
    expect(
      await screen.findByText("Table 2, round 1: This round was already handled."),
    ).toBeVisible();
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(1));
  });

  it("sends a decision that got no answer again under the same key", async () => {
    const { user, received } = show();
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/rounds/:id/approve",
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await approve("Table 2"));
    expect(await within(await card("Table 2")).findByText(/Can't reach the server/)).toBeVisible();

    await user.click(await approve("Table 2"));
    expect(await screen.findByText(/Table 2, round 1: approved/)).toBeVisible();
    expect(received.map(({ key }) => key)).toEqual(lost);
  });

  it("shows what the server says about the note beside it", async () => {
    const { user } = show();
    server.use(
      http.post("*/api/v1/rounds/:id/reject", () =>
        refuseFields(422, "validation", "Some fields are not valid", { note: "Too long" }),
      ),
    );
    await user.click(await reject("Yonas"));
    await user.click(screen.getByRole("radio", { name: "Other" }));
    await user.type(screen.getByRole("textbox", { name: "Note" }), "Guest left");
    await user.click(screen.getByRole("button", { name: "Reject round" }));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Note" })).toHaveAccessibleDescription("Too long"),
    );
  });

  it("says when nothing is waiting", async () => {
    show([]);
    expect(await screen.findByText("No rounds are waiting for approval.")).toBeVisible();
  });

  it("says so when the queue cannot be read", async () => {
    show();
    server.use(http.get("*/api/v1/approvals", () => HttpResponse.json(null, { status: 500 })));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the rounds");
  });
});
