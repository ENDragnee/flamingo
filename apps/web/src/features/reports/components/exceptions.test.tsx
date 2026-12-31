import { QueryClient } from "@tanstack/react-query";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentStaff } from "@/server/staff";
import { refetchLive } from "@/shared/own-pace.client";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { ABEL, createReportsApi, exceptionOf, HANA, ME, revenueOf } from "../testing/reports-api";
import { ReportsScreen } from "./reports-screen";

const getStaff = vi.fn<() => Promise<Partial<CurrentStaff> | null>>();
vi.mock("@/server/staff", () => ({ getStaff: () => getStaff() }));
vi.mock("@/env", () => ({ env: { VENUE_TIME_ZONE: "Africa/Addis_Ababa" } }));

beforeEach(() => {
  // 01:00 on 31 December in Addis Ababa.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T22:00:00.000Z") });
  getStaff.mockResolvedValue({ id: ME, screens: ["/admin/reports", "/admin/audit"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const RANGE = "?from=2026-12-24&to=2026-12-30";
const PATH = "*/api/v1/reports/exceptions";
const [discount, payment, rejected, short] = [
  exceptionOf("4", { approvedBy: { id: ABEL.id, name: ABEL.name } }),
  exceptionOf("3", {
    kind: "manual_payment",
    staff: { id: ABEL.id, name: ABEL.name },
    amount: 57_000,
    reason: "Telebirr was down",
    method: "telebirr",
    reference: "TB-1",
  }),
  exceptionOf("2", { kind: "rejected_round", amount: null, reason: "Item unavailable" }),
  exceptionOf("1", {
    kind: "cash_difference",
    amount: -15_000,
    reason: "Change given twice",
    label: null,
    billId: null,
  }),
];
const ALL = [discount, payment, rejected, short];

async function show(world: Parameters<typeof createReportsApi>[0] = {}) {
  const api = createReportsApi({ exceptions: ALL, ...world });
  server.use(...api.handlers);
  const queryClient = new QueryClient();
  renderWithProviders(<>{await ReportsScreen()}</>, { queryClient });
  const part = within(await screen.findByRole("region", { name: "Exceptions" }));
  const chip = (name: RegExp) =>
    within(part.getByRole("group", { name: "Kind of exception" })).getByRole("button", { name });
  const rows = async () =>
    within(await part.findByRole("list", { name: "Exceptions" })).getAllByRole("listitem");
  return { ...api, queryClient, user: userEvent.setup(), part, chip, rows };
}

describe("The list", () => {
  it("shows when, what, who, why and how much, and each kind's own fields", async () => {
    const { rows, exceptionReads } = await show();
    const [first, second, third, last] = await rows();
    expect(first).toHaveTextContent(
      "20:00 29 Dec 2026 Discount · Table 4 Given by Hana Girma Reason: Group booking Approved by: Abel Bekele 300.00 ETB",
    );
    expect(second).toHaveTextContent(
      "Manual payment · Table 4 Taken by Abel Bekele Reason: Telebirr was down Method: Telebirr Reference: TB-1 Reviewed: Not yet 570.00 ETB with any tip",
    );
    expect(third).toHaveTextContent("Rejected by Hana Girma Reason: Item unavailable");
    expect(third).not.toHaveTextContent("ETB");
    expect(last).toHaveTextContent("Day closed by Hana Girma Reason: Change given twice");
    expect(last).toHaveTextContent("-150.00 ETB short");
    expect(exceptionReads).toEqual([RANGE]);
  });

  it("keeps every chip's count when one kind is chosen", async () => {
    const { rows, chip, exceptionReads, user } = await show();
    await rows();
    await user.click(chip(/^Manual payment/));
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(exceptionReads).toEqual([RANGE, `${RANGE}&kinds=manual_payment`]);
    expect(chip(/^All/)).toHaveTextContent("All 4");
    expect(chip(/^Discount/)).toHaveTextContent("Discount 1 · 300.00 ETB");
    expect(chip(/^Manual/)).toHaveTextContent("Manual payment 1 · 570.00 ETB");
    expect(chip(/^Manual/)).toHaveAttribute("aria-pressed", "true");
    expect(chip(/^Rejected/)).toHaveTextContent(/^Rejected round 1$/);
  });

  it("filters to one staff member, the counts too, and says when nothing matches", async () => {
    const { rows, part, chip, exceptionReads, user } = await show();
    await part.findByRole("option", { name: "Abel Bekele (deactivated)" });
    await user.selectOptions(part.getByLabelText("Staff member"), ABEL.id);
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(exceptionReads.at(-1)).toBe(`${RANGE}&staffId=${ABEL.id}`);
    expect(chip(/^All/)).toHaveTextContent("All 1");
    await user.click(chip(/^Void/));
    expect(await part.findByText("Nothing matches.")).toBeVisible();
  });

  it("offers no staff filter, and asks for no names, without the activity log", async () => {
    getStaff.mockResolvedValue({ id: ME, screens: ["/admin/reports"] });
    const { rows, part, actorReads } = await show();
    expect(await rows()).toHaveLength(4);
    expect(part.queryByLabelText("Staff member")).not.toBeInTheDocument();
    expect(actorReads).toEqual([]);
  });

  it("says when there is none", async () => {
    const { part } = await show({ exceptions: [] });
    expect(await part.findByText("No exceptions in these dates.")).toBeVisible();
  });

  it("is left out under a business chip, which says so", async () => {
    const { user } = await show();
    await user.click(screen.getByRole("button", { name: "Bar" }));
    expect(screen.queryByRole("region", { name: "Exceptions" })).not.toBeInTheDocument();
    expect(screen.getByText(/exceptions.*are not split by business/)).toBeVisible();
  });
});

describe("Load more", () => {
  it("sends the same filters with the cursor, and drops it when they change", async () => {
    const { rows, part, chip, exceptionReads, user } = await show({
      pageSize: 2,
      exceptions: ["4", "3", "2"].map((id) => exceptionOf(id)),
    });
    await rows();
    await user.click(chip(/^Discount/));
    await waitFor(() => expect(exceptionReads.at(-1)).toBe(`${RANGE}&kinds=discount`));
    await user.click(await part.findByRole("button", { name: "Load more" }));
    await waitFor(async () => expect(await rows()).toHaveLength(3));
    expect((await rows())[2]).toHaveFocus();
    expect(exceptionReads.at(-1)).toBe(`${RANGE}&kinds=discount&cursor=2`);
    expect(part.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    // The totals are the whole range's, not the page's.
    expect(chip(/^Discount/)).toHaveTextContent("Discount 3 · 900.00 ETB");

    await user.click(chip(/^Comp/));
    await waitFor(() => expect(exceptionReads.at(-1)).toBe(`${RANGE}&kinds=comp`));
  });

  it("keeps the rows when the next page is refused", async () => {
    const { rows, part, user } = await show({ pageSize: 1 });
    await rows();
    const words = "This link to a page is no longer valid";
    server.use(
      http.get(PATH, () =>
        refuseFields(422, "validation", "Some fields are not valid", { cursor: words }),
      ),
    );
    await user.click(part.getByRole("button", { name: "Load more" }));
    expect(await part.findByRole("alert")).toHaveTextContent(words);
    expect(await rows()).toHaveLength(1);
  });
});

describe("Reading it", () => {
  it("is not live, and is read again by Refresh", async () => {
    const { rows, chip, queryClient, exceptionReads, user } = await show({
      revenue: revenueOf({ includesOpenDay: true }),
    });
    await rows();
    await user.click(chip(/^Discount/));
    await waitFor(() => expect(exceptionReads).toHaveLength(2));
    await act(() => refetchLive(queryClient));
    expect(exceptionReads).toHaveLength(2);
    await user.click(await screen.findByRole("button", { name: "Refresh" }));
    // The chosen kind's, and every kind's for the chips.
    await waitFor(() => expect(exceptionReads).toHaveLength(4));
  });

  it("says when it took too long, and tries again when asked", async () => {
    const words = "This report took too long. Choose a shorter range.";
    const api = createReportsApi({ exceptions: ALL });
    server.use(
      http.get(PATH, () => refuse(503, "unavailable", words), { once: true }),
      ...api.handlers,
    );
    renderWithProviders(<>{await ReportsScreen()}</>);
    const part = within(await screen.findByRole("region", { name: "Exceptions" }));
    expect(await part.findByRole("alert")).toHaveTextContent(words);
    await userEvent.click(part.getByRole("button", { name: "Try again" }));
    expect(await part.findByRole("list", { name: "Exceptions" })).toBeVisible();
    expect(part.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("takes the rows and the counts away once they may not be seen", async () => {
    const { rows, part, chip, user } = await show({
      revenue: revenueOf({ includesOpenDay: true }),
    });
    await rows();
    server.use(http.get(PATH, () => refuse(403, "forbidden", "Reports are off")));
    await user.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await part.findByRole("alert")).toHaveTextContent("You can't see the reports");
    expect(part.queryByRole("list", { name: "Exceptions" })).not.toBeInTheDocument();
    expect(chip(/^Discount/)).toHaveTextContent(/^Discount\s*$/);
  });
});

describe("Download CSV", () => {
  it("asks with the filters on screen and no cursor, and says a refusal until they change", async () => {
    // jsdom has neither.
    URL.createObjectURL = () => "blob:1";
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { rows, part, chip, exports, user } = await show({ pageSize: 1 });
    await rows();
    await part.findByRole("option", { name: HANA.name });
    await user.selectOptions(part.getByLabelText("Staff member"), HANA.id);
    await user.click(chip(/^Discount/));
    await rows();
    const download = part.getByRole("button", { name: "Download CSV of exceptions" });
    await user.click(download);
    expect(await part.findByText(/^Downloaded flamingo-exceptions-/)).toBeVisible();
    expect(exports).toEqual([`exceptions${RANGE}&kinds=discount&staffId=${HANA.id}`]);

    const words = "Over 10,000 rows: choose a shorter range or a filter";
    server.use(
      http.get(`${PATH}/export`, () =>
        refuseFields(422, "validation", "Some fields are not valid", { to: words }),
      ),
    );
    await user.click(download);
    expect(await part.findByRole("alert")).toHaveTextContent(`Nothing was downloaded. ${words}`);
    await user.click(chip(/^All/));
    expect(part.queryByRole("alert")).not.toBeInTheDocument();
  });
});
