import type { PublicRoomType, SiteSettingsPublic } from "@waldo/contracts";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_HEADLINE } from "@/content/site";
import type { GuestFlags } from "../view-models/site";
import { AskUs } from "./ask-us-screen";
import { Booking, BookingButton, Headline, RoomRates } from "./home-screen";
import { BookingNav } from "./public-frame";
import { SiteFooter } from "./site-footer";

const publicSite = vi.fn<() => Promise<{ facts: SiteSettingsPublic; flags: GuestFlags }>>();
const publicRooms = vi.fn<() => Promise<PublicRoomType[]>>();
vi.mock("@/server/public-page", () => ({
  publicSite: () => publicSite(),
  publicRooms: () => publicRooms(),
}));

const FACTS: SiteSettingsPublic = {
  headline: "Your evening starts here",
  address: "Bole Road, Addis Ababa",
  hours: "Bar 10:00–01:00",
  phone: "+251 900 000 000",
  mapUrl: "https://maps.example.com/flamingo",
};
const UNSET: SiteSettingsPublic = {
  headline: null,
  address: null,
  hours: null,
  phone: null,
  mapUrl: null,
};
const OPEN: GuestFlags = { requests: true, inn: true, lounge: true };

function given(facts: Partial<SiteSettingsPublic> = {}, flags: Partial<GuestFlags> = {}) {
  publicSite.mockResolvedValue({ facts: { ...FACTS, ...facts }, flags: { ...OPEN, ...flags } });
}

const links = () =>
  screen.queryAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);

beforeEach(() => given());

describe("the footer", () => {
  it("shows the address with its map, the hours and the phone to call", async () => {
    render(await SiteFooter());
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("WhereBole Road, Addis Ababa");
    expect(footer).toHaveTextContent("OpenBar 10:00–01:00");
    expect(links()).toEqual([
      ["Open the map", "https://maps.example.com/flamingo"],
      ["+251 900 000 000", "tel:+251900000000"],
    ]);
  });

  it("leaves out a phone that is not set", async () => {
    given({ phone: null });
    render(await SiteFooter());
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(["Where", "Open"]);
  });

  it("is not there with nothing set", async () => {
    given(UNSET);
    render(await SiteFooter());
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });
});

describe("the headline", () => {
  it("is admin's", async () => {
    render(await Headline());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(FACTS.headline!);
  });

  it("is the site's own until admin sets one", async () => {
    given(UNSET);
    render(await Headline());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(SITE_HEADLINE);
  });
});

describe("the request links", () => {
  it("are both there while everything is on", async () => {
    render(<>{await BookingNav()}</>);
    expect(links()).toEqual([
      ["Book a room", "/request/room"],
      ["Book a table", "/request/lounge"],
    ]);
  });

  it("keep only the table with the inn off", async () => {
    given({}, { inn: false });
    render(
      <>
        {await BookingNav()}
        {await BookingButton()}
        {await Booking()}
      </>,
    );
    expect(links()).toEqual(Array(3).fill(["Book a table", "/request/lounge"]));
    expect(screen.getByRole("region", { name: "Book a table" })).toBeInTheDocument();
  });

  it("give way to the phone with requests off", async () => {
    given({}, { requests: false });
    render(
      <>
        {await BookingNav()}
        {await BookingButton()}
        {await Booking()}
      </>,
    );
    expect(links()).toEqual(Array(2).fill(["Call us", "tel:+251900000000"]));
    expect(screen.getByRole("region")).toHaveTextContent(
      "Online requests are closed. Please call Flamingo on +251 900 000 000.",
    );
  });

  it("leave nothing behind with requests off and no phone", async () => {
    given({ phone: null }, { requests: false });
    const { container } = render(
      <>
        {await BookingNav()}
        {await BookingButton()}
        {await Booking()}
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the rooms", () => {
  const standard: PublicRoomType = {
    id: "01900000-0000-7000-8000-000000000001",
    name: "Standard",
    maxGuests: 2,
    nightlyRate: 240_000,
    description: null,
  };

  it("show each type from its rate", async () => {
    publicRooms.mockResolvedValue([standard]);
    render(await RoomRates());
    const types = within(screen.getByRole("list", { name: "Room types" }));
    expect(types.getByRole("listitem")).toHaveTextContent(
      "Standard Up to 2 guests from 2,400 ETB a night",
    );
  });

  it("show no empty list without a type", async () => {
    publicRooms.mockResolvedValue([]);
    render(await RoomRates());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

describe("a page that is not built yet", () => {
  const words = { call: "Call us to book.", ask: "Ask at the front desk." };

  it("gives the phone", async () => {
    render(await AskUs(words));
    expect(screen.getByText("Call us to book.")).toBeInTheDocument();
    expect(links()).toEqual([["Call +251 900 000 000", "tel:+251900000000"]]);
  });

  it("sends guests to the staff without one", async () => {
    given({ phone: null });
    render(await AskUs(words));
    expect(screen.getByText("Ask at the front desk.")).toBeInTheDocument();
    expect(links()).toEqual([]);
  });
});
