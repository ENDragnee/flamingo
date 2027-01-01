import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { createAuditApi, detailOf, entryOf, ME, MERON } from "../testing/audit-api";
import { ActivityLog } from "./activity-log.client";

/** 01:00 on 31 December in Addis Ababa, while it is still 30 December in UTC. */
const NOW = new Date("2026-12-30T22:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function show(world: Parameters<typeof createAuditApi>[0] = {}) {
  const api = createAuditApi(world);
  server.use(...api.handlers);
  renderWithProviders(<ActivityLog staffId={ME} timeZone="Africa/Addis_Ababa" />);
  return { ...api, user: userEvent.setup() };
}

const rows = async () => within(await screen.findByRole("list", { name: "Entries" }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const setDate = (label: "From" | "To", value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("The list", () => {
  it("shows when, who, what, the reason, and the outcome only when it is not a success", async () => {
    show({
      entries: [
        entryOf("2", { reason: "Guests left" }),
        entryOf("1", {
          actor: null,
          actorLabel: "nobody@example.com",
          action: "auth.sign-in-failed",
          entityType: "session",
          outcome: "denied",
        }),
      ],
    });
    const [voided, signIn] = (await rows()).getAllByRole("listitem");
    expect(voided).toHaveTextContent("20:00 30 Dec 2026 Meron Tadesse Bill voided Guests left");
    expect(voided).not.toHaveTextContent("Done");
    expect(signIn).toHaveTextContent("nobody@example.com Failed sign-in Refused");
  });

  it("starts on the venue's today, and lets the API choose it", async () => {
    const { reads } = show();
    expect(await screen.findByText("Nothing is in the log for today yet.")).toBeVisible();
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-31");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-31");
    expect(reads).toEqual([""]);
  });

  it("sends every filter, both dates once one is chosen, and says when nothing matches", async () => {
    const { reads, user } = show({
      actors: [
        { ...MERON, deactivated: false },
        { id: "22222222-2222-4222-8222-222222222222", name: "Abel Bekele", deactivated: true },
      ],
    });
    await screen.findByRole("option", { name: "Abel Bekele (deactivated)" });
    setDate("From", "2026-12-30");
    await waitFor(() => expect(reads.at(-1)).toBe("?from=2026-12-30&to=2026-12-31"));
    await user.selectOptions(screen.getByLabelText("Staff member"), "Meron Tadesse");
    await user.click(button("Money changes"));
    await user.selectOptions(screen.getByLabelText("Outcome"), "Refused, or failed sign-in");
    await waitFor(() =>
      expect(reads.at(-1)).toBe(
        `?from=2026-12-30&to=2026-12-31&actorId=${MERON.id}&group=money&outcome=denied`,
      ),
    );
    expect(await screen.findByText("Nothing matches.")).toBeVisible();

    await user.click(button("Back to today"));
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-31");
    await waitFor(() =>
      expect(reads.at(-1)).toBe(`?actorId=${MERON.id}&group=money&outcome=denied`),
    );
  });

  it("asks for a date left empty and sends nothing", async () => {
    const { reads } = show({ entries: [entryOf("1")] });
    await rows();
    setDate("To", "");
    expect(screen.getByLabelText("To")).toHaveAccessibleDescription("Choose a date");
    expect(screen.getByText("Choose both dates to see the log.")).toBeVisible();
    expect(button("Download CSV")).toBeDisabled();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(reads).toEqual([""]);
  });

  it("loads more with the same filters and the cursor, and drops it for other filters", async () => {
    const { reads, user } = show({
      pageSize: 2,
      entries: [entryOf("3"), entryOf("2"), entryOf("1", { reason: "The oldest" })],
    });
    await user.click(button("Money changes"));
    await waitFor(() => expect(reads.at(-1)).toBe("?group=money"));
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    const last = await screen.findByRole("button", { name: /The oldest/ });
    expect(last).toHaveFocus();
    expect((await rows()).getAllByRole("listitem")).toHaveLength(3);
    expect(reads.at(-1)).toBe("?group=money&cursor=2");
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();

    await user.click(button("Inn"));
    await waitFor(() => expect(reads.at(-1)).toBe("?group=inn"));
  });

  it("keeps the rows when the next page is refused", async () => {
    const { user } = show({ pageSize: 1, entries: [entryOf("2"), entryOf("1")] });
    await rows();
    const words = "This link to a page is no longer valid";
    server.use(
      http.get("*/api/v1/audit", () =>
        refuseFields(422, "validation", "Some fields are not valid", { cursor: words }),
      ),
    );
    await user.click(button("Load more"));
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect((await rows()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("puts a refused range at its date, in the API's words", async () => {
    show();
    const words = "The end date is before the start date";
    server.use(
      http.get("*/api/v1/audit", () =>
        refuseFields(422, "validation", "Some fields are not valid", { to: words }),
      ),
    );
    setDate("To", "2026-12-01");
    await waitFor(() => expect(screen.getByLabelText("To")).toHaveAccessibleDescription(words));
    expect(screen.getByLabelText("To")).toBeInvalid();
    expect(screen.getByLabelText("From")).toBeValid();
  });

  it("says when a query took too long, and tries again when asked", async () => {
    const api = createAuditApi({ entries: [entryOf("1")] });
    const words = "This report took too long. Choose a shorter range.";
    server.use(
      http.get("*/api/v1/audit", () => refuse(503, "unavailable", words), { once: true }),
      ...api.handlers,
    );
    renderWithProviders(<ActivityLog staffId={ME} timeZone="Africa/Addis_Ababa" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    await userEvent.click(button("Try again"));
    expect((await rows()).getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("An entry", () => {
  it("shows its changes, reason, record and request, and gives the focus back", async () => {
    const entry = entryOf("7", { reason: "Guests left" });
    const { user } = show({
      entries: [entry],
      details: [
        detailOf(entry, {
          changes: {
            truncated: true,
            changes: [
              { path: "status", before: "open", after: "voided", kind: "changed" },
              { path: "roundsRejected", before: null, after: 2, kind: "added" },
              { path: "idNumber", before: "[REDACTED]", after: null, kind: "removed" },
            ],
          },
          metadata: { source: "cashier" },
          requestId: "req-1",
          ipAddress: "198.51.100.7",
          userAgent: "Firefox",
        }),
      ],
    });
    const row = within((await rows()).getByRole("listitem")).getByRole("button");
    await user.click(row);
    const panel = screen.getByRole("region", { name: "Entry" });
    const changes = within(await within(panel).findByRole("list", { name: "Changes" }));
    expect(changes.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "StatusBefore: openAfter: voided",
      "Rounds rejectedBefore: not setAfter: 2",
      "Id numberBefore: [REDACTED]After: not set",
    ]);
    for (const text of [
      "When30 Dec 2026, 20:00:05",
      "WhoMeron Tadesse",
      "ReasonGuests left",
      "RecordBillbill-12",
      "There were more changes than are listed here.",
      "Sourcecashier",
      "Requestreq-1",
      "IP address198.51.100.7",
      "BrowserFirefox",
    ]) {
      expect(panel).toHaveTextContent(text);
    }
    // It only reads: the way out, and the way to the record's other entries.
    expect(
      within(panel)
        .getAllByRole("button")
        .map((one) => one.textContent),
    ).toEqual(["Close", "Show this record's history"]);
    expect(within(panel).queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Close" }));
    expect(panel).not.toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it("closes when a filter changes", async () => {
    const entry = entryOf("7");
    const { user } = show({ entries: [entry], details: [detailOf(entry)] });
    await user.click(within((await rows()).getByRole("listitem")).getByRole("button"));
    expect(await screen.findByText("This entry has no changed fields.")).toBeVisible();
    await user.click(button("Stock"));
    expect(screen.queryByRole("region", { name: "Entry" })).not.toBeInTheDocument();
  });

  it("says so when it can't be read", async () => {
    const { user } = show({ entries: [entryOf("7")] });
    await user.click(within((await rows()).getByRole("listitem")).getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No such audit entry");
  });
});

describe("The history of one record", () => {
  const changed = entryOf("9", {
    action: "booking.changed",
    entityType: "booking",
    entityId: "booking-1",
  });
  const other = entryOf("8");
  const created = entryOf("3", {
    at: "2026-11-02T09:00:00.000Z",
    action: "booking.created",
    entityType: "booking",
    entityId: "booking-1",
  });
  const entries = [changed, other, created];
  const details = [
    detailOf(created, {
      changes: {
        truncated: false,
        changes: [{ path: "nights", before: null, after: 2, kind: "added" }],
      },
    }),
    detailOf(changed),
  ];

  it("lists every entry of it from an entry, with its changes, and goes back to the log as it was", async () => {
    const { reads, user } = show({ entries, details });
    await user.click(button("Inn"));
    await waitFor(() => expect(reads.at(-1)).toBe("?group=inn"));
    await user.click(await screen.findByRole("button", { name: /Booking changed/ }));
    await user.click(button("Show this record's history"));

    const heading = screen.getByRole("heading", { name: "History of one record: Booking" });
    expect(heading).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Entry" })).not.toBeInTheDocument();
    await waitFor(async () => expect((await rows()).getAllByRole("listitem")).toHaveLength(2));
    // One read, with the longest range there is and none of the log's other filters.
    expect(reads.slice(1)).toEqual([
      "?group=inn",
      "?from=2025-12-31&to=2026-12-31&entityType=booking&entityId=booking-1",
    ]);
    expect(screen.getByLabelText("From")).toHaveValue("2025-12-31");

    await user.click(button(/Room booked/));
    const panel = within(screen.getByRole("region", { name: "Entry" }));
    expect(await panel.findByRole("list", { name: "Changes" })).toHaveTextContent(
      "NightsBefore: not setAfter: 2",
    );
    expect(panel.queryByRole("button", { name: /history/ })).not.toBeInTheDocument();

    await user.click(button("Back to the whole log"));
    expect(screen.queryByRole("heading", { name: /History/ })).not.toBeInTheDocument();
    expect(button("Inn")).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(button(/Booking changed/)).toHaveFocus());
  });

  it("is what the file has too", async () => {
    URL.createObjectURL = () => "blob:1";
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { exports, user } = show({ entries, details });
    await user.click(await screen.findByRole("button", { name: /Booking changed/ }));
    await user.click(button("Show this record's history"));
    await user.click(button("Download CSV"));
    await waitFor(() =>
      expect(exports).toEqual([
        "?from=2025-12-31&to=2026-12-31&entityType=booking&entityId=booking-1",
      ]),
    );
  });

  it("is not offered for an entry that names no record", async () => {
    const { user } = show({ entries: [entryOf("1", { entityType: "session", entityId: null })] });
    await user.click(within((await rows()).getByRole("listitem")).getByRole("button"));
    expect(screen.getByRole("region", { name: "Entry" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /history/ })).not.toBeInTheDocument();
  });
});

describe("Download CSV", () => {
  let files: Blob[];
  let names: string[];
  beforeEach(() => {
    files = [];
    names = [];
    // jsdom has neither.
    URL.createObjectURL = (file: Blob) => `blob:${files.push(file)}`;
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
  });

  it("saves the server's file under its name, for the filters on screen without the cursor", async () => {
    const { exports, reads, user } = show({ pageSize: 1, entries: [entryOf("2"), entryOf("1")] });
    await user.click(button("Money changes"));
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    await waitFor(() => expect(reads.at(-1)).toBe("?group=money&cursor=1"));
    const before = reads.length;
    await user.click(button("Download CSV"));
    expect(await screen.findByText(/^Downloaded flamingo-audit-2026-12-30/)).toBeVisible();
    expect(exports).toEqual(["?group=money"]);
    expect(names).toEqual(["flamingo-audit-2026-12-30-to-2026-12-30.csv"]);
    // The byte-order mark is still there for spreadsheets.
    const bytes = new Uint8Array(await files[0]!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    // The download is itself in the log, so the list is read again.
    await waitFor(() => expect(reads.length).toBeGreaterThan(before));
  });

  it("says why on the screen when it is refused, until the filters change", async () => {
    const { user } = show({ entries: [entryOf("1")] });
    await rows();
    const words = "Over 10,000 rows: choose a shorter range or a filter";
    server.use(
      http.get("*/api/v1/audit/export", () =>
        refuseFields(422, "validation", "Some fields are not valid", { to: words }),
      ),
    );
    await user.click(button("Download CSV"));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Nothing was downloaded. ${words}`);
    expect(screen.getByLabelText("To")).toHaveAccessibleDescription(words);
    expect(names).toEqual([]);
    expect((await rows()).getAllByRole("listitem")).toHaveLength(1);

    await user.click(button("Stock"));
    expect(screen.queryByText(/Nothing was downloaded/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("To")).toBeValid();
  });

  it("does not save an error page as a file", async () => {
    const { user } = show();
    server.use(
      http.get("*/api/v1/audit/export", () => new HttpResponse("<html>", { status: 502 })),
    );
    await user.click(button("Download CSV"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nothing was downloaded. Try again.",
    );
    expect(names).toEqual([]);
  });
});
