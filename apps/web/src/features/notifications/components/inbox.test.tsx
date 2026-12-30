import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NOTIFICATION_KINDS, type NotificationView, type RealtimeEvent } from "@waldo/contracts";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { applyLivePayload } from "@/shared/live-payloads";
import { SERVER_UNREACHABLE } from "@/shared/api-refusal";
import { refuse } from "@/shared/testing/refusals";
import { createInboxHandlers, notice } from "../testing/inbox-api";
import type { Opens } from "../view-models/inbox";
import { Inbox } from "./inbox.client";

const WAITER: Opens = { screens: ["/floor"], opensTabs: true };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const ready = (table: number, minutes: number) =>
  notice(`Table ${table}: K-10${table} is ready for pickup`, ago(minutes));

function show(inbox: readonly NotificationView[], opens: Opens = WAITER) {
  const api = createInboxHandlers(inbox);
  server.use(...api.handlers);
  // Kept as the app keeps it, so what is cached outlives a screen.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = renderWithProviders(
    <>
      <Inbox staffId="waiter-1" {...opens} />
      <p>The screen below</p>
    </>,
    { queryClient },
  );
  const signal = (event: RealtimeEvent) => act(() => applyLivePayload(queryClient, event));
  return {
    ...api,
    queryClient,
    user: userEvent.setup(),
    announced: () => container.querySelector("[aria-live=polite]")!.textContent,
    arrives: (one: NotificationView) => {
      api.elsewhere.add(one);
      signal({ type: "notification.changed", id: one.id, notification: one });
    },
    dismissedElsewhere: ({ id }: NotificationView) => {
      api.elsewhere.dismiss(id);
      signal({ type: "notification.changed", id, dismissed: true });
    },
  };
}

const region = () => screen.getByRole("region", { name: "Notifications" });
const rows = () => within(region()).queryAllByRole("listitem");
const titles = () => rows().map((row) => row.querySelector("span")!.textContent);
const dismissOf = (one: NotificationView) =>
  screen.getByRole("button", { name: `Dismiss ${one.title}` });
const loaded = (count: number) => waitFor(() => expect(rows()).toHaveLength(count));

describe("Inbox", () => {
  it("shows the title, the body when there is one, the wait and a named Dismiss", async () => {
    const back = notice("V2: round 1 was sent back", ago(5), {
      kind: "round_rejected",
      body: "Item unavailable: no tibs",
      href: "/floor/bills/bill-2",
    });
    show([ready(5, 0), back]);
    await loaded(2);
    expect(rows()[0]).toHaveTextContent(/^Table 5: K-105 is ready for pickupjust nowDismiss/);
    expect(rows()[1]).toHaveTextContent("Item unavailable: no tibs5 min ago");
    expect(within(rows()[1]!).getByRole("link")).toHaveAttribute("href", "/floor/bills/bill-2");
    expect(dismissOf(back)).toHaveClass("min-h-11");
  });

  it("takes no room while it is read or empty", async () => {
    const { queryClient } = show([]);
    expect(region()).toHaveClass("sr-only");
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(region()).toHaveClass("sr-only");
    expect(region()).toBeEmptyDOMElement();
  });

  it("says when it can't be read, leaves the screen alone, and tries again", async () => {
    let broken = true;
    const { user } = show([ready(5, 1)]);
    server.use(
      http.get("*/api/v1/notifications", () =>
        broken ? refuse(500, "internal", "Something broke") : undefined,
      ),
    );
    expect(await screen.findByText("Couldn't load your notifications.")).toBeVisible();
    expect(screen.getByText("The screen below")).toBeVisible();
    broken = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await loaded(1);
    expect(screen.queryByText("Couldn't load your notifications.")).not.toBeInTheDocument();
  });

  it("reads again when a notification arrives after a read that failed", async () => {
    let broken = true;
    const { arrives } = show([ready(5, 1)]);
    server.use(
      http.get("*/api/v1/notifications", () =>
        broken ? refuse(500, "internal", "Something broke") : undefined,
      ),
    );
    await screen.findByText("Couldn't load your notifications.");
    broken = false;
    arrives(ready(6, 0));
    await loaded(2);
    expect(screen.queryByText("Couldn't load your notifications.")).not.toBeInTheDocument();
  });

  it("shows the newest two, and the rest on demand", async () => {
    const five = [1, 2, 3, 4, 5].map((table) => ready(table, table));
    const { user } = show(five);
    await loaded(2);
    expect(titles()).toEqual(five.slice(0, 2).map(({ title }) => title));
    await user.click(screen.getByRole("button", { name: "Show all 5 notifications" }));
    expect(rows()).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "Show fewer notifications" }));
    expect(rows()).toHaveLength(2);
  });

  it("opens without dismissing", async () => {
    const one = ready(5, 1);
    const { dismissals } = show([one]);
    await loaded(1);
    fireEvent.click(within(rows()[0]!).getByRole("link"));
    expect(dismissals).toEqual([]);
    expect(rows()).toHaveLength(1);
  });

  it("shows every kind, with no link where the person can't go", async () => {
    const each = NOTIFICATION_KINDS.map((kind, index) =>
      notice(`About ${kind}`, ago(index), { kind, href: "/requests/r1" }),
    );
    const { user } = show(each, { screens: ["/cashier"], opensTabs: false });
    await loaded(2);
    await user.click(screen.getByRole("button", { name: /^Show all/ }));
    expect(titles()).toEqual(each.map(({ title }) => title));
    expect(within(region()).queryByRole("link")).not.toBeInTheDocument();
    await user.click(dismissOf(each[0]!));
    await loaded(each.length - 1);
  });
});

it("shows nothing of the person who signed out on the same browser", async () => {
  const theirs = ready(5, 1);
  const { queryClient, arrives } = show([theirs]);
  await loaded(1);
  arrives(ready(6, 0));
  await loaded(2);
  cleanup();

  const mine = ready(7, 1);
  server.use(http.get("*/api/v1/notifications", () => HttpResponse.json({ data: [mine] })));
  renderWithProviders(<Inbox staffId="waiter-2" {...WAITER} />, { queryClient });
  expect(region()).toBeEmptyDOMElement();
  await loaded(1);
  expect(titles()).toEqual([mine.title]);
});

describe("Dismiss", () => {
  it("removes one the server says was already handled, without an error", async () => {
    const [one, two] = [ready(5, 1), ready(6, 2)];
    const { user, elsewhere } = show([one, two]);
    await loaded(2);
    elsewhere.dismiss(one.id);
    await user.click(dismissOf(one));
    await loaded(1);
    expect(titles()).toEqual([two.title]);
    expect(within(region()).queryByText(/already|no longer/)).not.toBeInTheDocument();
  });

  it("keeps one that got no answer, says so, and lets the person try again", async () => {
    const one = ready(5, 1);
    const { user, dismissals } = show([one]);
    await loaded(1);
    server.use(
      http.post("*/api/v1/notifications/:id/dismiss", () => HttpResponse.error(), { once: true }),
    );
    await user.click(dismissOf(one));
    expect(await screen.findByText(SERVER_UNREACHABLE)).toBeVisible();
    expect(dismissOf(one)).toHaveAttribute("aria-disabled", "false");
    await user.click(dismissOf(one));
    await loaded(0);
    expect(dismissals).toEqual([one.id]);
  });

  it("dismisses several tapped quickly, even while the first is being sent", async () => {
    const four = [1, 2, 3, 4].map((table) => ready(table, table));
    const { dismissals, user } = show(four);
    await loaded(2);
    await user.click(screen.getByRole("button", { name: /^Show all/ }));
    for (const one of four.slice(0, 3)) fireEvent.click(dismissOf(one));
    await loaded(1);
    expect(titles()).toEqual([four[3]!.title]);
    expect([...dismissals].sort()).toEqual(four.slice(0, 3).map(({ id }) => id));
  });

  it("keeps the list still for a double tap, so the next one is not dismissed", async () => {
    const [one, two] = [ready(5, 1), ready(6, 2)];
    const { dismissals, queryClient } = show([one, two]);
    await loaded(2);
    // What is under the thumb: the first row's button, whichever row that is.
    const underThumb = () => within(rows()[0]!).getByRole("button");
    fireEvent.click(underThumb());
    fireEvent.click(underThumb());
    await waitFor(() => expect(dismissals).toEqual([one.id]));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    // Answered, and still in its place.
    fireEvent.click(underThumb());
    expect(titles()).toEqual([one.title, two.title]);
    await loaded(1);
    expect(titles()).toEqual([two.title]);
    expect(dismissals).toEqual([one.id]);
  });

  it("does not come back from a read that began before it", async () => {
    const [one, two] = [ready(5, 1), ready(6, 2)];
    const { user, queryClient } = show([one, two]);
    await loaded(2);
    let answer = () => {};
    server.use(
      http.get("*/api/v1/notifications", async () => {
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json({ data: [one, two] });
      }),
    );
    const reading = queryClient.invalidateQueries();
    await user.click(dismissOf(one));
    await loaded(1);
    answer();
    await act(() => reading);
    expect(titles()).toEqual([two.title]);
  });
});

describe("live", () => {
  it("adds one that arrives and reads it out politely, but not what was there", async () => {
    const { arrives, announced } = show([ready(5, 3)]);
    await loaded(1);
    expect(announced()).toBe("");
    arrives(notice("V2: round 1 was sent back", ago(0), { body: "Out of stock" }));
    await loaded(2);
    expect(announced()).toBe("V2: round 1 was sent back. Out of stock");
  });

  it("keeps one that arrives while the first read is under way", async () => {
    const old = ready(5, 3);
    const { arrives } = show([old]);
    server.use(
      // The answer as it was before the notification was written.
      http.get("*/api/v1/notifications", async () => {
        await delay(50);
        return HttpResponse.json({ data: [old] });
      }),
    );
    const late = ready(6, 0);
    arrives(late);
    expect(rows()).toHaveLength(0);
    await loaded(2);
    expect(titles()).toEqual([late.title, old.title]);
  });

  it("drops one dismissed elsewhere, such as an attended call", async () => {
    const call = notice("Table 5 is calling", ago(0), { kind: "table_call", href: "/floor" });
    const { arrives, dismissedElsewhere, announced } = show([]);
    await waitFor(() => expect(region()).toBeEmptyDOMElement());
    arrives(call);
    await loaded(1);
    dismissedElsewhere(call);
    await loaded(0);
    expect(announced()).toBe("");
  });
});

describe("the keyboard's focus", () => {
  it("goes to the next Dismiss, then the last, then the inbox itself", async () => {
    const [one, two, three] = [ready(1, 1), ready(2, 2), ready(3, 3)];
    const { user } = show([one, two, three]);
    await loaded(2);
    await user.click(screen.getByRole("button", { name: /^Show all/ }));
    act(() => dismissOf(two).focus());
    await user.keyboard("{Enter}");
    // Not lost while it is sent.
    expect(dismissOf(two)).toHaveFocus();
    await loaded(2);
    expect(dismissOf(three)).toHaveFocus();
    await user.keyboard("{Enter}");
    await loaded(1);
    expect(dismissOf(one)).toHaveFocus();
    await user.keyboard("{Enter}");
    await loaded(0);
    expect(region()).toHaveFocus();
  });

  it("is not taken from what the person went on to", async () => {
    const [one, two] = [ready(1, 1), ready(2, 2)];
    const { dismissedElsewhere } = show([one, two]);
    await loaded(2);
    act(() => dismissOf(one).focus());
    act(() => dismissOf(one).blur());
    await Promise.resolve();
    dismissedElsewhere(one);
    await loaded(1);
    expect(document.body).toHaveFocus();
  });
});
