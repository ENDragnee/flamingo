import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "@waldo/testing/msw";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestTable } from "@/server/public-page";
import { NO_ANSWER, NOT_SENT, OUT_OF_DATE, TABLE_UNREAD, TOO_MANY } from "../view-models/call";
import { CallWaiter } from "./call-waiter.client";
import { TableCall, TableHeading } from "./table-screen";

const guestTable = vi.fn<(qrCode: string) => Promise<GuestTable>>();
vi.mock("@/server/public-page", () => ({
  guestTable: (qrCode: string) => guestTable(qrCode),
  guestMenu: vi.fn(),
}));

const ON_THE_WAY = "A waiter is on the way";
const button = () => screen.getByRole("button", { name: "Call waiter" });

describe("a table's page", () => {
  const params = Promise.resolve({ qrCode: "code-V1" });
  const show = async (table: GuestTable) => {
    guestTable.mockResolvedValue(table);
    render(
      <>
        {await TableHeading({ params })}
        {await TableCall({ params })}
      </>,
    );
  };

  it("names the table and offers a waiter", async () => {
    await show({ state: "live", label: "V1" });
    expect(guestTable).toHaveBeenCalledWith("code-V1");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Table V1$/);
    expect(button()).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  it.each([
    ["outOfDate", OUT_OF_DATE],
    ["unread", TABLE_UNREAD],
  ] as const)("has no call button when the table is %s, and says why", async (state, words) => {
    await show({ state });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Menu$/);
    expect(screen.getByRole("alert")).toHaveTextContent(words);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("calling a waiter", () => {
  let keys: (string | null)[];
  let paths: string[];

  /** Answers one press after another; the last answer stays. */
  function answer(...answers: (() => Response | Promise<Response>)[]) {
    server.use(
      http.post("*/api/public/tables/:code/call", ({ request }) => {
        keys.push(request.headers.get("idempotency-key"));
        paths.push(new URL(request.url).pathname);
        return (answers.length > 1 ? answers.shift()! : answers[0]!)();
      }),
    );
  }
  const coming = () => HttpResponse.json({ data: { message: ON_THE_WAY } });
  const refuse = (status: number, code: string) => () =>
    HttpResponse.json({ error: { code, message: "For developers" } }, { status });

  beforeEach(() => {
    keys = [];
    paths = [];
  });

  it("says a waiter is on the way, and again after a later press with a new key", async () => {
    answer(coming);
    const user = userEvent.setup();
    render(<CallWaiter qrCode="code-V1" />);
    await user.click(button());
    expect(await screen.findByText(ON_THE_WAY)).toBeInTheDocument();
    await user.click(button());
    expect(await screen.findByText(ON_THE_WAY)).toBeInTheDocument();

    expect(paths).toEqual(Array(2).fill("/api/public/tables/code-V1/call"));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("sends one call while it is on its way", async () => {
    let arrive = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    answer(async () => {
      await held;
      return coming();
    });
    const user = userEvent.setup();
    render(<CallWaiter qrCode="code-V1" />);
    await user.dblClick(button());
    const busy = await screen.findByRole("button", { name: "Calling…" });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    await user.click(busy);
    arrive();
    expect(await screen.findByText(ON_THE_WAY)).toBeInTheDocument();
    expect(keys).toHaveLength(1);
  });

  it("tries again under the same key when no answer came", async () => {
    answer(() => HttpResponse.error(), coming);
    const user = userEvent.setup();
    render(<CallWaiter qrCode="code-V1" />);
    await user.click(button());
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
    await user.click(button());
    expect(await screen.findByText(ON_THE_WAY)).toBeInTheDocument();
    expect(screen.queryByText(NO_ANSWER)).not.toBeInTheDocument();
    expect(keys[1]).toBe(keys[0]);
  });

  it.each([
    [429, "rate_limited", TOO_MANY],
    [500, "internal", NOT_SENT],
  ])("keeps the button after a %i, and says what to do", async (status, code, words) => {
    answer(refuse(status, code));
    const user = userEvent.setup();
    render(<CallWaiter qrCode="code-V1" />);
    await user.click(button());
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "false");
  });

  it("takes the button away once the code was replaced", async () => {
    answer(refuse(404, "not_found"));
    const user = userEvent.setup();
    render(<CallWaiter qrCode="code-V1" />);
    await user.click(button());
    expect(await screen.findByText(OUT_OF_DATE)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
