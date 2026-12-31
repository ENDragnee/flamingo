import {
  FORM_TOKEN_MAX_AGE_MS,
  FORM_TOKEN_MIN_AGE_MS,
  REQUEST_MESSAGES,
  type PublicRoomType,
  type PublicSection,
} from "@waldo/contracts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "@waldo/testing/msw";
import { http, HttpResponse } from "msw";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ANSWER, NOT_SENT } from "../view-models/requests";
import type { GuestFlags } from "../view-models/site";
import { LoungeRequestForm, RoomRequestForm } from "./request-forms.client";
import { LoungeRequest, RoomRequest } from "./request-screen";

const PHONE = "+251 900 000 000";
const CLOSED = `Online requests are closed. Please call Flamingo on ${PHONE}.`;
const DELUXE: PublicRoomType = {
  id: "01900000-0000-7000-8000-000000000001",
  name: "Deluxe",
  maxGuests: 3,
  nightlyRate: 360_000,
  description: null,
};
const TERRACE: PublicSection = { id: "01900000-0000-7000-8000-000000000002", name: "Terrace" };

const publicSite = vi.fn<() => Promise<unknown>>();
vi.mock("@/server/public-page", () => ({
  publicSite: () => publicSite(),
  publicRooms: () => Promise.resolve([DELUXE]),
  loungeAreas: () => Promise.resolve([TERRACE]),
}));

interface Sent {
  path: string;
  key: string | null;
  body: Record<string, unknown>;
  /** Since the token it carries was given, on the server's own clock. */
  tokenAge: number;
}

let sent: Sent[];
let tokens: number[];
/** Moves the page's clock on, so a test need not wait for the token to be old enough. */
let skipped: number;
const later = (ms: number) => (skipped += ms);

type Answer = () => Response | Promise<Response>;
const received: Answer = () =>
  HttpResponse.json({ data: { message: REQUEST_MESSAGES.received } }, { status: 201 });
const refuse =
  (status: number, code: string, message: string, details?: object): Answer =>
  () =>
    HttpResponse.json({ error: { code, message, ...(details && { details }) } }, { status });
const wrong = (field: string, message: string) =>
  refuse(422, "validation", message, { fields: [{ field, messages: [message] }] });
const off = refuse(403, "forbidden", CLOSED, { reason: "module-off" });

/** Answers one after another; the last one stays. */
const inTurn = (answers: Answer[]) => () => (answers.length > 1 ? answers.shift()! : answers[0]!)();

function answerRequests(...answers: Answer[]) {
  const next = inTurn(answers);
  server.use(
    http.post("*/api/public/requests/:kind", async ({ request }) => {
      const body = (await request.json()) as Sent["body"];
      sent.push({
        path: new URL(request.url).pathname,
        key: request.headers.get("idempotency-key"),
        body,
        tokenAge: performance.now() - tokens[Number(body["formToken"])]!,
      });
      return next();
    }),
  );
}

const giveToken: Answer = () => {
  tokens.push(performance.now());
  return HttpResponse.json({ data: { token: String(tokens.length - 1) } });
};

function answerTokens(...answers: Answer[]) {
  server.use(http.get("*/api/public/requests/token", inTurn(answers)));
}

beforeEach(() => {
  sent = [];
  tokens = [];
  skipped = 0;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => now() + skipped);
  // The page's wait for its token takes no real time: the clock moves on instead.
  const setTimer = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms = 0) => {
    const waitsForToken = ms > 1_000 && ms < 5_000;
    if (waitsForToken) later(ms);
    return setTimer(run, waitsForToken ? 0 : ms);
  }) as typeof setTimeout);
  answerTokens(giveToken);
});
afterEach(() => vi.restoreAllMocks());

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = () => fireEvent.click(screen.getByRole("button", { name: "Send request" }));

function fillRoom() {
  type("Your name", "Abebe Kebede");
  type("Phone", "0911 234 567");
  type("Check-in", "2027-01-12");
  type("Check-out", "2027-01-14");
}

/** The room form, filled in, with a token that is old enough. */
async function openRoom() {
  render(<RoomRequestForm types={[DELUXE]} phone={PHONE} />);
  fillRoom();
  await waitFor(() => expect(tokens).toHaveLength(1));
  // The page reads the answer a moment after it was given.
  await new Promise((resolve) => setTimeout(resolve, 50));
  later(10_000);
}

describe("asking for a room", () => {
  it("says it is received in place of the fields, and that nothing is booked", async () => {
    answerRequests(received);
    await openRoom();
    fireEvent.change(field("Room type"), { target: { value: DELUXE.id } });
    expect(screen.getByText("from 3,600 ETB a night")).toBeInTheDocument();
    press();

    const message = await screen.findByText(REQUEST_MESSAGES.received);
    expect(message).toHaveFocus();
    expect(screen.getByText(/Nothing is booked until/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the site" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.path).toBe("/api/public/requests/room");
    expect(sent[0]!.key).toBeTruthy();
    expect(sent[0]!.body).toEqual({
      guestName: "Abebe Kebede",
      phone: "+251911234567",
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      guests: 2,
      roomTypeId: DELUXE.id,
      formToken: "0",
    });
  });

  it("goes to the first wrong field and sends nothing", async () => {
    answerRequests(received);
    await openRoom();
    type("Check-out", "2027-01-12");
    press();
    const checkOut = field("Check-out");
    expect(checkOut).toHaveAccessibleDescription(REQUEST_MESSAGES.checkOutBeforeCheckIn);
    expect(checkOut).toHaveFocus();
    expect(sent).toHaveLength(0);

    // Typing elsewhere neither takes the focus back nor keeps an old message.
    field("Your name").focus();
    type("Check-in", "2027-01-11");
    expect(field("Your name")).toHaveFocus();
    expect(checkOut).not.toHaveAttribute("aria-invalid");
  });

  it("shows the server's own checks under their fields, and keeps what was typed", async () => {
    answerRequests(wrong("checkInDate", REQUEST_MESSAGES.checkInPast), received);
    await openRoom();
    press();
    await waitFor(() =>
      expect(field("Check-in")).toHaveAccessibleDescription(REQUEST_MESSAGES.checkInPast),
    );
    expect(field("Check-in")).toHaveFocus();
    expect(field("Your name")).toHaveValue("Abebe Kebede");
    expect(field("Check-out")).toHaveValue("2027-01-14");

    type("Check-in", "2027-01-13");
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    // It is another request, so it has a key of its own.
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });

  it("sends once, however often it is pressed", async () => {
    let arrive = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    answerRequests(async () => {
      await held;
      return received();
    });
    await openRoom();
    const send = screen.getByRole("button", { name: "Send request" });
    fireEvent.click(send);
    fireEvent.click(send);
    const busy = await screen.findByRole("button", { name: "Sending…" });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(busy);
    // What is on its way stays as it was sent.
    type("Your name", "Someone else");
    expect(field("Your name")).toHaveValue("Abebe Kebede");
    arrive();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent).toHaveLength(1);
  });
});

describe("trying again", () => {
  it("sends the very same request while nobody answered", async () => {
    answerRequests(() => HttpResponse.error(), refuse(500, "internal", "x"), received);
    await openRoom();
    press();
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
    // Even with a token that has expired: the server knows the request by its whole body.
    later(FORM_TOKEN_MAX_AGE_MS);
    press();
    expect(await screen.findByText(NOT_SENT)).toBeInTheDocument();
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent).toHaveLength(3);
    for (const { key, body } of sent) {
      expect(key).toBe(sent[0]!.key);
      expect(body).toEqual(sent[0]!.body);
    }
  });

  it("is a new request once something was changed", async () => {
    answerRequests(() => HttpResponse.error(), received);
    await openRoom();
    press();
    await screen.findByText(NO_ANSWER);
    type("Number of guests", "3");
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent[1]!.body["guests"]).toBe(3);
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });

  it.each([
    ["phone", "You have sent 5 requests in 24 hours.", { reason: "phone_limit" }],
    ["address", REQUEST_MESSAGES.tooManyFromAddress, undefined],
  ])("shows the server's words over the %s's limit", async (_whose, words, details) => {
    answerRequests(refuse(429, "rate_limited", words, details));
    await openRoom();
    press();
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(field("Your name")).toHaveValue("Abebe Kebede");
    expect(screen.getByRole("button", { name: "Send request" })).toBeInTheDocument();
  });
});

describe("the token", () => {
  it("is never younger than 3 seconds when it is sent", async () => {
    answerRequests(received);
    render(<RoomRequestForm types={[DELUXE]} phone={PHONE} />);
    fillRoom();
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.tokenAge).toBeGreaterThan(FORM_TOKEN_MIN_AGE_MS);
  });

  it("is asked for again when the first did not come, and is still old enough", async () => {
    const failing = vi.fn<Answer>(() => HttpResponse.error());
    answerTokens(failing, failing, giveToken);
    answerRequests(received);
    render(<RoomRequestForm types={[DELUXE]} phone={PHONE} />);
    fillRoom();
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    press();
    // Said only now that it matters, with everything typed still there.
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
    expect(field("Your name")).toHaveValue("Abebe Kebede");
    expect(sent).toHaveLength(0);

    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent[0]!.tokenAge).toBeGreaterThan(FORM_TOKEN_MIN_AGE_MS);
  });

  it("is replaced after 2 hours without a word, and is old enough again", async () => {
    answerRequests(received);
    await openRoom();
    later(FORM_TOKEN_MAX_AGE_MS);
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body["formToken"]).toBe("1");
    expect(sent[0]!.tokenAge).toBeGreaterThan(FORM_TOKEN_MIN_AGE_MS);
  });

  it("is replaced when the server calls it expired, under a new key", async () => {
    answerRequests(wrong("formToken", REQUEST_MESSAGES.formToken), received);
    await openRoom();
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent.map(({ body }) => body["formToken"])).toEqual(["0", "1"]);
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
    expect(sent[1]!.tokenAge).toBeGreaterThan(FORM_TOKEN_MIN_AGE_MS);
    expect(screen.queryByText(REQUEST_MESSAGES.formToken)).not.toBeInTheDocument();
  });
});

describe("the hidden field", () => {
  it("is out of everyone's way, and sent when a bot fills it in", async () => {
    answerRequests(received);
    await openRoom();
    const hidden = document.querySelector<HTMLInputElement>('input[name="website"]')!;
    expect(hidden).toHaveAttribute("tabindex", "-1");
    expect(hidden).toHaveAttribute("autocomplete", "off");
    expect(hidden.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole("textbox", { name: "Website" })).not.toBeInTheDocument();
    const user = userEvent.setup();
    for (let step = 0; step < 12; step++) {
      await user.tab();
      expect(hidden).not.toHaveFocus();
    }

    hidden.value = "https://spam.example.com";
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent[0]!.body["website"]).toBe("https://spam.example.com");
  });
});

describe("asking for a table", () => {
  it("sends the lounge's fields, and shows what only the server knows", async () => {
    answerRequests(wrong("date", REQUEST_MESSAGES.datePast), received);
    render(<LoungeRequestForm areas={[TERRACE]} phone={PHONE} />);
    await waitFor(() => expect(tokens).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    later(10_000);
    type("Your name", "Saba Tesfaye");
    type("Phone", "0911234567");
    type("Date", "2026-01-20");
    type("Time", "20:00");
    type("Number of guests", "6");
    type("Area", TERRACE.id);
    type("Anything else? (optional)", "A birthday");
    press();
    await waitFor(() =>
      expect(field("Date")).toHaveAccessibleDescription(REQUEST_MESSAGES.datePast),
    );
    expect(field("Date")).toHaveFocus();

    type("Date", "2027-01-20");
    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    expect(sent[1]!.path).toBe("/api/public/requests/lounge");
    expect(sent[1]!.body).toEqual({
      guestName: "Saba Tesfaye",
      phone: "+251911234567",
      date: "2027-01-20",
      time: "20:00",
      partySize: 6,
      sectionId: TERRACE.id,
      note: "A birthday",
      formToken: "0",
    });
  });
});

describe("while requests are closed", () => {
  const given = (flags: Partial<GuestFlags>, phone: string | null = PHONE) =>
    publicSite.mockResolvedValue({
      facts: { phone },
      flags: { requests: true, inn: true, lounge: true, ...flags },
    });
  const forms = () => screen.queryAllByRole("form").map((one) => one.getAttribute("aria-label"));

  it.each([
    ["everything on", {}, ["Ask for a room", "Ask for a table"]],
    ["requests off", { requests: false }, []],
    ["the inn off", { inn: false }, ["Ask for a table"]],
    ["the lounge off", { lounge: false }, ["Ask for a room"]],
  ])("offers with %s only what is open", async (_what, flags, open) => {
    given(flags);
    render(
      <>
        {await RoomRequest()}
        {await LoungeRequest()}
      </>,
    );
    expect(forms()).toEqual(open);
    expect(screen.queryAllByText(CLOSED)).toHaveLength(2 - open.length);
    for (const call of screen.queryAllByRole("link", { name: `Call ${PHONE}` })) {
      expect(call).toHaveAttribute("href", "tel:+251900000000");
    }
  });

  it("asks to call without a number when none is set", async () => {
    given({ requests: false }, null);
    render(await RoomRequest());
    expect(screen.getByText(REQUEST_MESSAGES.closedNoPhone)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Call/ })).not.toBeInTheDocument();
  });

  it("says so as the form opens, when they closed after the page was read", async () => {
    answerTokens(off);
    render(<RoomRequestForm types={[]} phone={PHONE} />);
    expect(await screen.findByText(CLOSED)).toBeInTheDocument();
    expect(forms()).toEqual([]);
  });

  it("says so in place of the form, when they closed while it was filled in", async () => {
    answerRequests(off);
    await openRoom();
    press();
    expect(await screen.findByText(CLOSED)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: `Call ${PHONE}` })).toBeInTheDocument();
    expect(forms()).toEqual([]);
  });
});

describe("leaving the page and coming back", () => {
  const page = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <RoomRequestForm types={[DELUXE]} phone={PHONE} />
    </Activity>
  );

  it("keeps a form half filled in, and starts again after one that was sent", async () => {
    answerRequests(received);
    const { rerender } = render(page("visible"));
    fillRoom();
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(field("Your name")).toHaveValue("Abebe Kebede");
    // It has its token already.
    expect(tokens.length).toBeLessThanOrEqual(1);

    press();
    await screen.findByText(REQUEST_MESSAGES.received);
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(field("Your name")).toHaveValue("");
    expect(screen.queryByText(REQUEST_MESSAGES.received)).not.toBeInTheDocument();
  });
});
