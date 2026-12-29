import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ABEL, createFloorHandlers, ME, tabNamed } from "../testing/floor-api";
import { OpenTabs } from "./open-tabs.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const NOW = Date.parse("2026-12-29T18:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

// A fixed clock. Only what the screen's clock uses: requests keep real timers.
beforeEach(() => {
  push.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

function show(floor: Parameters<typeof createFloorHandlers>[0], canOpen = true) {
  const api = createFloorHandlers(floor);
  server.use(...api.handlers);
  renderWithProviders(<OpenTabs staffId={ME.id} canOpen={canOpen} />);
  return { ...api, user: userEvent.setup() };
}

const button = (name: string) => screen.findByRole("button", { name });

/** Opens the form, types the guest's name and sends it. */
async function openTab(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await button("Open a tab"));
  await user.type(screen.getByLabelText("Guest's name"), name);
  await user.click(await button("Open tab"));
}

describe("OpenTabs", () => {
  it("lists each tab with its owner, total and age, and links to its bill", async () => {
    show({
      tabs: [
        tabNamed("Yonas", { openedAt: ago(5 * 60), total: 24_000, owner: ABEL }),
        tabNamed("Marta", { openedAt: ago(0) }),
      ],
    });
    const cards = await screen.findAllByRole("article");
    // "Long-running tab": opened 5 hours ago.
    expect(cards[0]).toHaveTextContent("YonasAbel Tesfaye · open for 5 h240.00 ETB");
    expect(cards[1]).toHaveTextContent("MartaYour tab · just opened0.00 ETB");
    expect(within(cards[0]!).getByRole("link")).toHaveAttribute("href", "/floor/bills/tab-Yonas");
  });

  it("keeps the age right on an open screen", async () => {
    show({ tabs: [tabNamed("Yonas", { openedAt: ago(59) })] });
    expect(await screen.findByText(/open for 59 min/)).toBeVisible();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText(/open for 1 h/)).toBeVisible();
  });

  it("opens a tab under the guest's name and goes to its bill", async () => {
    const { user, received } = show({});
    expect(await screen.findByText("No tabs are open.")).toBeVisible();
    await openTab(user, " Yonas ");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/tab-Yonas"));
    expect(received).toEqual(["POST /tabs Yonas"]);
  });

  it("asks for a name before sending anything", async () => {
    const { user, received } = show({});
    await openTab(user, " ");
    expect(await screen.findByText("Enter the guest's name")).toBeVisible();
    expect(screen.getByLabelText("Guest's name")).toHaveFocus();
    expect(received).toEqual([]);
  });

  it("says when the day is not open, and keeps the name", async () => {
    const { user } = show({ dayOpen: false });
    await openTab(user, "Yonas");
    expect(
      await screen.findByText("The day has not been opened yet. Ask the cashier."),
    ).toBeVisible();
    expect(screen.getByLabelText("Guest's name")).toHaveValue("Yonas");
    expect(push).not.toHaveBeenCalled();
  });

  it("offers no tab to someone who may not open one", async () => {
    show({ tabs: [tabNamed("Yonas")] }, false);
    expect(await screen.findByRole("article")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  describe("when no answer came", () => {
    /** The next request to open a tab loses its answer; `opened` when the server had made it. */
    const loseAnswer = (api: ReturnType<typeof show>, opened: boolean) =>
      server.use(
        http.post(
          "*/api/v1/tabs",
          () => {
            if (opened) api.elsewhere.openTab("Yonas");
            return HttpResponse.error();
          },
          { once: true },
        ),
      );

    it("goes to the tab when it was opened, without sending again", async () => {
      const api = show({ tabs: [tabNamed("Yonas", { id: "tab-older" })] });
      loseAnswer(api, true);
      await openTab(api.user, "Yonas");
      await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/tab-Yonas"));
      expect(api.received).toEqual([]);
    });

    it("says it was not opened, and then sends it again", async () => {
      const api = show({});
      loseAnswer(api, false);
      await openTab(api.user, "Yonas");
      expect(await screen.findByText(/the tab is not among the open tabs/)).toBeVisible();
      await api.user.click(await button("Open tab"));
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      expect(api.received).toEqual(["POST /tabs Yonas"]);
    });

    it("sends nothing more until the tabs could be read, also after closing the form", async () => {
      const api = show({});
      await button("Open a tab");
      loseAnswer(api, true);
      server.use(http.get("*/api/v1/tabs", () => HttpResponse.error(), { once: true }));
      await openTab(api.user, "Yonas");
      expect(await screen.findByText(/Can't reach the server/)).toBeVisible();

      await api.user.click(await button("Cancel"));
      await openTab(api.user, "Yonas");
      await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/tab-Yonas"));
      expect(api.received).toEqual([]);
    });
  });
});
