import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ABEL, boardTable, callFrom, createFloorHandlers, ME } from "../testing/floor-api";
import { GuestCalls } from "./guest-calls.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const NOW = Date.parse("2026-12-29T18:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

beforeEach(() => {
  push.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

function show(floor: Parameters<typeof createFloorHandlers>[0]) {
  const api = createFloorHandlers(floor);
  server.use(...api.handlers);
  renderWithProviders(<GuestCalls staffId={ME.id} />);
  return { ...api, user: userEvent.setup() };
}

const attend = (label: string) => screen.findByRole("button", { name: `Attend ${label}` });

const free = boardTable("V1");
const abels = boardTable("V2", { waiter: ABEL });

describe("GuestCalls", () => {
  it("lists every call in the server's order, with its table, section, waiter and wait", async () => {
    show({
      calls: [
        callFrom(abels, { createdAt: ago(6) }),
        callFrom(free, { createdAt: ago(2) }),
        callFrom(boardTable("V3", { waiter: ME }), { createdAt: ago(0) }),
      ],
    });
    const cards = await screen.findAllByRole("article");
    expect(cards.map((card) => within(card).getByRole("paragraph").textContent)).toEqual([
      "V2 · LoungeAbel Tesfaye · 6 min ago",
      "V1 · LoungeUnassigned · 2 min ago",
      "V3 · LoungeYour table · just now",
    ]);
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("attends a call, which leaves the list, and opens the table", async () => {
    const { user, received, attendKeys } = show({ tables: [free], calls: [callFrom(free)] });
    await user.click(await attend("V1"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-V1"));
    expect(received).toEqual(["POST /calls/call-V1/attend", "POST /bills table-V1"]);
    expect(attendKeys).toEqual([expect.any(String)]);
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
  });

  it("says above the list that another waiter was first, and opens nothing", async () => {
    const { user, elsewhere, received } = show({ tables: [free], calls: [callFrom(free)] });
    const button = await attend("V1");
    elsewhere.attend("call-V1");
    await user.click(button);
    expect(
      await screen.findByText("V1: Another waiter was first and is on the way."),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
    expect(received).toEqual(["POST /calls/call-V1/attend"]);
    expect(push).not.toHaveBeenCalled();
  });

  it("goes to the bill of another waiter's table, without opening one", async () => {
    const bill = { id: "bill-9", owner: ABEL, total: 0, status: "seated" as const };
    const { user, received } = show({ tables: [{ ...abels, bill }], calls: [callFrom(abels)] });
    await user.click(await attend("V2"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-9"));
    expect(received).toEqual(["POST /calls/call-V2/attend"]);
  });

  it("stays and says whose table it is when that has no bill", async () => {
    const { user } = show({ tables: [abels], calls: [callFrom(abels)] });
    await user.click(await attend("V2"));
    expect(
      await screen.findByText("V2 is Abel Tesfaye's table, and has no open bill."),
    ).toBeVisible();
    expect(push).not.toHaveBeenCalled();
  });

  it("does the same when the table was assigned to someone else just before", async () => {
    // The call still says "Unassigned"; the table no longer is.
    const { user } = show({
      tables: [boardTable("V1", { waiter: ABEL })],
      calls: [callFrom(free)],
    });
    await user.click(await attend("V1"));
    expect(
      await screen.findByText("V1 is Abel Tesfaye's table, and has no open bill."),
    ).toBeVisible();
  });

  it("says when the day is not open, once the call is attended", async () => {
    const { user } = show({ tables: [free], calls: [callFrom(free)], dayOpen: false });
    await user.click(await attend("V1"));
    expect(
      await screen.findByText("V1: The day has not been opened yet. Ask the cashier."),
    ).toBeVisible();
  });

  it("sends an Attend that got no answer again under the same key", async () => {
    const { user, attendKeys } = show({ tables: [free], calls: [callFrom(free)] });
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/calls/:id/attend",
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await attend("V1"));
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();
    await user.click(await attend("V1"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(attendKeys).toEqual(lost);
  });
});
