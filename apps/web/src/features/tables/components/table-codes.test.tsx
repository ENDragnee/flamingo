import { listTableQrCodes } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Activity, useEffect, useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawnCodes } from "@/server/table-codes";
import { refuse } from "@/shared/testing/refusals";
import { createVenueHandlers } from "../testing/venue-api";
import { TableCodeScreen, TableCodesScreen } from "./table-codes-screen";
import { TablesAdmin } from "./tables-admin.client";

const { drawnTableCodes, refresh } = vi.hoisted(() => ({
  drawnTableCodes: vi.fn<() => Promise<DrawnCodes | null>>(),
  refresh: vi.fn<() => void>(),
}));
vi.mock("@/server/table-codes", () => ({ drawnTableCodes }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const CODES = "*/api/v1/venue/tables/qr-codes";
const REPLACE = "*/api/v1/venue/tables/:id/qr-code";
const params = (label: string) => Promise.resolve({ id: `table-${label}` });

/** The codes as the server draws them now; a code's link stands for its drawing. */
let drawings = 0;
async function draw(): Promise<DrawnCodes> {
  const { data } = (await listTableQrCodes()).data;
  drawings += 1;
  return {
    drawnAt: String(drawings),
    codes: data.map(({ id, label, section, link, qrIssuedAt, version }) => ({
      id,
      label,
      section: section.name,
      issuedAt: qrIssuedAt,
      version,
      image: link,
    })),
  };
}

/** A page as Next shows it: drawn on the server, and again on `router.refresh()`. */
function Page({ first, screenOf }: { first: ReactNode; screenOf: () => Promise<ReactNode> }) {
  const [drawn, setDrawn] = useState(first);
  useEffect(() => {
    refresh.mockImplementation(() => void screenOf().then((next) => act(() => setDrawn(next))));
  }, [screenOf]);
  return drawn;
}

beforeEach(() => {
  server.use(...createVenueHandlers());
  refresh.mockReset();
  drawnTableCodes.mockReset().mockImplementation(draw);
});

const image = (label: string) => screen.findByAltText(`QR code for table ${label}`);
const noImage = () => expect(screen.queryByAltText(/QR code/)).not.toBeInTheDocument();
const button = (name: string) => screen.getByRole("button", { name });

/** Opens V1's page. `beside` is another screen, shown in its place after `leave()`. */
async function openCode(beside: ReactNode = null) {
  const screenOf = () => TableCodeScreen({ params: params("V1") });
  const first = await screenOf();
  let show: (here: boolean) => void = () => {};
  function Browser() {
    const [here, setHere] = useState(true);
    useEffect(() => {
      show = setHere;
    }, []);
    return (
      <>
        <Activity mode={here ? "visible" : "hidden"}>
          <Page first={first} screenOf={screenOf} />
        </Activity>
        <Activity mode={here ? "hidden" : "visible"}>{beside}</Activity>
      </>
    );
  }
  renderWithProviders(<Browser />);
  const user = userEvent.setup();
  return {
    user,
    leave: () => act(() => show(false)),
    comeBack: () => act(() => show(true)),
    askToReplace: () => user.click(button("Replace code")),
    async replace() {
      await user.click(button("Replace code"));
      await user.click(await screen.findByRole("button", { name: "Replace it" }));
    },
  };
}

describe("Print all codes", () => {
  it("puts every live table's code on the sheet with its label and what it is for", async () => {
    renderWithProviders(<>{await TableCodesScreen()}</>);
    const sheet = within(screen.getByRole("region", { name: "Codes to print" }));
    const cards = sheet.getAllByRole("figure");
    expect(cards).toHaveLength(14);
    expect(cards[0]).toHaveTextContent("Table V1Scan to see the menu and call a waiter");
    expect(within(cards[0]!).getByRole("img")).toHaveAttribute(
      "src",
      "http://localhost:3000/t/V1-code-0",
    );
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await userEvent.click(button("Print"));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it("says so when there are no tables, and when the codes cannot be read", async () => {
    drawnTableCodes.mockResolvedValueOnce({ drawnAt: "1", codes: [] });
    const { unmount } = renderWithProviders(<>{await TableCodesScreen()}</>);
    expect(screen.getByText(/There are no tables yet/)).toBeVisible();
    unmount();
    drawnTableCodes.mockResolvedValueOnce(null);
    renderWithProviders(<>{await TableCodesScreen()}</>);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the codes.");
  });
});

describe("QR code", () => {
  it("is opened from the table's row, and the sheet from above the list", async () => {
    renderWithProviders(<TablesAdmin />);
    expect(await screen.findByRole("link", { name: "QR code for V1" })).toHaveAttribute(
      "href",
      "/admin/tables/qr-codes/table-V1",
    );
    expect(screen.getByRole("link", { name: "Print all codes" })).toHaveAttribute(
      "href",
      "/admin/tables/qr-codes",
    );
  });

  it("says that a table which is not there has no code", async () => {
    renderWithProviders(<>{await TableCodeScreen({ params: params("V99") })}</>);
    expect(screen.getByText(/has been removed/)).toBeVisible();
    noImage();
  });

  it("is drawn again before it is shown to someone who comes back", async () => {
    const { leave, comeBack } = await openCode();
    await image("V1");
    leave();
    // Replaced in another browser meanwhile.
    await fetch("http://localhost/api/v1/venue/tables/table-V1/qr-code", {
      method: "POST",
      body: JSON.stringify({ version: 0 }),
    });
    comeBack();
    expect(screen.queryByAltText(/QR code/)).not.toBeInTheDocument();
    expect(button("Print code")).toBeDisabled();
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-1"));
  });
});

describe("Replace code", () => {
  it("asks first, and changes nothing when admin says no", async () => {
    const { user, askToReplace } = await openCode();
    await askToReplace();
    expect(
      await screen.findByText("The printed code for V1 will stop working. Replace it?"),
    ).toBeVisible();
    await user.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(refresh).not.toHaveBeenCalled();
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-0"));
  });

  it("shows the new code and says to print it", async () => {
    const { replace } = await openCode();
    await replace();
    expect(await screen.findByRole("status")).toHaveTextContent(/V1 has a new code. Print it/);
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-1"));
    expect(button("Print code")).toBeEnabled();
  });

  it("never shows the old code while the new one is on its way", async () => {
    const { replace } = await openCode();
    refresh.mockImplementation(() => {});
    await replace();
    expect(await screen.findByText("Loading the code…")).toBeVisible();
    noImage();
    expect(button("Print code")).toBeDisabled();
  });

  it("sends one request for two quick taps", async () => {
    const sent = vi.fn<() => void>();
    server.use(http.post(REPLACE, () => void sent()));
    const { askToReplace } = await openCode();
    await askToReplace();
    const confirm = await screen.findByRole("button", { name: "Replace it" });
    act(() => {
      confirm.click();
      confirm.click();
    });
    await screen.findByRole("status");
    expect(sent).toHaveBeenCalledOnce();
  });

  it("takes the new state when someone else edited the table, and lets admin decide again", async () => {
    const { user, askToReplace, replace } = await openCode();
    await askToReplace();
    await fetch("http://localhost/api/v1/venue/tables/table-V1", {
      method: "PATCH",
      body: JSON.stringify({ label: "V1", sectionId: "section-1", seats: 3, version: 0 }),
    });
    await user.click(button("Replace it"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Someone else has just changed table V1, so its code was not replaced/,
    );
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-0"));
    await replace();
    expect(await screen.findByRole("status")).toHaveTextContent(/V1 has a new code/);
  });

  it("says so when the table was removed meanwhile", async () => {
    const { user, askToReplace } = await openCode();
    await askToReplace();
    refresh.mockImplementation(() => {});
    await fetch("http://localhost/api/v1/venue/tables/table-V1", { method: "DELETE" });
    await user.click(button("Replace it"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Table V1 has been removed");
    noImage();
  });

  it("finds out what a lost answer said: replaced", async () => {
    server.use(
      http.post(
        REPLACE,
        async ({ request }) => {
          // It arrives, and its answer does not.
          await fetch(new Request(request.url, { method: "POST", body: await request.text() }));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const { replace } = await openCode();
    await replace();
    expect(await screen.findByRole("status")).toHaveTextContent(/V1 has a new code/);
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-1"));
  });

  it("finds out what a lost answer said: not replaced", async () => {
    server.use(http.post(REPLACE, () => HttpResponse.error(), { once: true }));
    const { replace } = await openCode();
    await replace();
    expect(await screen.findByRole("alert")).toHaveTextContent(/was not replaced.*Try again/);
    expect(await image("V1")).toHaveAttribute("src", expect.stringContaining("V1-code-0"));
  });

  it("does not guess while there is no connection, and checks again when asked", async () => {
    const { user, replace } = await openCode();
    server.use(
      http.post(REPLACE, () => HttpResponse.error(), { once: true }),
      http.get(CODES, () => HttpResponse.error(), { once: true }),
    );
    await replace();
    expect(await screen.findByRole("alert")).toHaveTextContent(/can't tell whether/);
    noImage();
    expect(button("Print code")).toBeDisabled();
    await user.click(button("Check again"));
    expect(await screen.findByText(/was not replaced/)).toBeVisible();
    expect(await image("V1")).toBeVisible();
  });

  it("keeps the question open with the reason when it is refused", async () => {
    server.use(
      http.post(REPLACE, () => refuse(401, "unauthenticated", "Sign in to continue"), {
        once: true,
      }),
    );
    const { replace } = await openCode();
    await replace();
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Your session has ended. Sign in again.")).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("leaves the tables list fresh for the next edit", async () => {
    const { user, replace, leave, comeBack } = await openCode(<TablesAdmin />);
    // The list was read, and a form opened, before the code was replaced.
    leave();
    await user.click(await screen.findByRole("button", { name: "Edit V1" }));
    comeBack();
    await image("V1");
    await replace();
    await screen.findByRole("status");
    leave();
    expect(await screen.findByLabelText("Tables")).toBeVisible();
    expect(screen.queryByLabelText("Edit table V1")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit V1" }));
    const panel = within(screen.getByLabelText("Edit table V1"));
    await user.clear(panel.getByLabelText("Seats"));
    await user.type(panel.getByLabelText("Seats"), "5");
    await user.click(panel.getByText("Save table"));
    expect(await panel.findByText("Saved")).toBeVisible();
  });
});
