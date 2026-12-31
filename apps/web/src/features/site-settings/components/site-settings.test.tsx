import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { SITE_HEADLINE } from "@/content/site";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { createSiteHandlers, siteOf } from "../testing/site-settings-api";
import { SiteSettingsScreen } from "./site-settings-screen";

const guestFlags = vi.fn(async () => ({ requests: true, inn: true, lounge: true }));
vi.mock("@/server/feature-flags", () => ({ guestFlags: () => guestFlags() }));

async function show(settings = siteOf()) {
  const api = createSiteHandlers(settings);
  server.use(...api.handlers);
  renderWithProviders(await SiteSettingsScreen());
  await screen.findByRole("form", { name: "Guest page" });
  const user = userEvent.setup();
  return {
    ...api,
    user,
    retype: async (label: string, text: string) => {
      await user.clear(field(label));
      if (text) await user.type(field(label), text);
    },
    save: () => user.click(saveButton()),
  };
}

const field = (label: string) => screen.getByLabelText(label);
const LIMIT = "Requests from one phone in 24 hours";
const saveButton = () => screen.getByRole("button", { name: "Save" });
const SEEN = "Saved. Guests see it on their next page load.";
const unset = () => screen.queryByRole("region", { name: "Not filled in yet" });

describe("SiteSettings", () => {
  it("shows the five facts and the limit, with nothing to save yet", async () => {
    await show();
    expect(field("Headline")).toHaveValue("Your evening starts here");
    expect(field("Address")).toHaveValue("Bole Road, Addis Ababa");
    expect(field("Opening hours")).toHaveValue("Bar 10:00–01:00");
    expect(field("Phone")).toHaveValue("+251 900 000 000");
    expect(field("Map link")).toHaveValue("https://maps.example.com/flamingo");
    expect(field(LIMIT)).toHaveValue("5");
    expect(saveButton()).toBeDisabled();
    expect(unset()).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^See the guest page/ })).toHaveAttribute("href", "/");
  });

  it("saves the new hours alone, says when guests see them, and saves again on the new version", async () => {
    const { received, retype, save } = await show();
    await retype("Opening hours", "Bar 09:00–01:00{Enter}Kitchen 07:00–22:00");
    await save();
    expect(await screen.findByText(SEEN)).toBeVisible();
    expect(field("Opening hours")).toHaveValue("Bar 09:00–01:00\nKitchen 07:00–22:00");
    expect(saveButton()).toBeDisabled();

    await retype(LIMIT, "3");
    expect(screen.queryByText(SEEN)).not.toBeInTheDocument();
    await save();
    expect(await screen.findByText("Saved. It counts from the next request.")).toBeVisible();
    expect(received).toEqual([
      { hours: "Bar 09:00–01:00\nKitchen 07:00–22:00", version: 3 },
      { requestsPerPhoneDay: 3, version: 4 },
    ]);
  });

  it("lists what is not filled in with what guests see meanwhile, as saved", async () => {
    const { received, retype, save } = await show(siteOf({ headline: null, mapUrl: null }));
    const items = () =>
      within(unset()!)
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(items()).toEqual([
      `Headline: guests see “${SITE_HEADLINE}”`,
      "Map link: the page has no link to a map",
    ]);
    await retype("Headline", "Come in");
    await retype("Phone", "");
    expect(items()).toHaveLength(2);
    await save();
    await screen.findByText(SEEN);
    expect(items()).toEqual([
      "Phone: the page shows no number to call",
      "Map link: the page has no link to a map",
    ]);
    expect(received).toEqual([{ headline: "Come in", phone: null, version: 3 }]);
  });

  it("checks the fields before anything is sent, and goes to the first wrong one", async () => {
    const { received, retype, save } = await show();
    await retype("Map link", "maps.example.com");
    await retype(LIMIT, "51");
    await save();
    expect(field("Map link")).toHaveAccessibleDescription(/Enter a link that starts with https/);
    expect(field(LIMIT)).toHaveAccessibleDescription(/Choose from 1 to 50 requests a day/);
    expect(field("Map link")).toHaveFocus();
    expect(field("Phone")).not.toHaveAttribute("aria-invalid");
    expect(received).toEqual([]);
  });

  it("puts the server's messages under the same fields", async () => {
    const { retype, save } = await show();
    server.use(
      http.patch("*/api/v1/settings/site", () =>
        refuseFields(422, "validation", "Some fields are not valid", { phone: "Not this number" }),
      ),
    );
    await retype("Phone", "0911");
    await save();
    await waitFor(() => expect(field("Phone")).toHaveAccessibleDescription("Not this number"));
    expect(field("Phone")).toHaveFocus();
    expect(field("Phone")).toHaveValue("0911");
  });

  it("keeps what was typed when another setting of the venue was saved, and saves it when asked again", async () => {
    const { received, changeElsewhere, retype, save } = await show();
    await retype("Opening hours", "Bar 09:00–01:00");
    changeElsewhere();
    await save();
    expect(await screen.findByText(/What you typed is still here/)).toHaveRole("alert");
    expect(field("Opening hours")).toHaveValue("Bar 09:00–01:00");
    expect(received).toHaveLength(1);
    await save();
    expect(await screen.findByText(SEEN)).toBeVisible();
    expect(received.map(({ version }) => version)).toEqual([3, 4]);
  });

  it("shows what someone else saved in the same field, and leaves their other changes alone", async () => {
    const { received, changeElsewhere, retype, save } = await show();
    await retype("Opening hours", "Bar 09:00–01:00");
    changeElsewhere({ hours: "Bar 12:00–01:00", phone: "0911 000 000" });
    await save();
    await screen.findByText(/What you typed is still here/);
    expect(field("Opening hours")).toHaveValue("Bar 09:00–01:00");
    expect(field("Opening hours")).toHaveAccessibleDescription(
      /Someone else saved “Bar 12:00–01:00” meanwhile/,
    );
    expect(field("Phone")).toHaveValue("0911 000 000");
    await save();
    await screen.findByText(SEEN);
    expect(received.at(-1)).toEqual({ hours: "Bar 09:00–01:00", version: 4 });
    expect(field("Phone")).toHaveValue("0911 000 000");
    expect(field("Opening hours")).not.toHaveAccessibleDescription(/Someone else/);
  });

  it("says no connection plainly, and finds a save whose answer was lost", async () => {
    const { loseNextAnswer, retype, save } = await show();
    await retype("Phone", "0911 000 000");
    loseNextAnswer();
    await save();
    expect(await screen.findByText(/Can't reach the server/)).toHaveRole("alert");
    expect(field("Phone")).toHaveValue("0911 000 000");
    await save();
    expect(await screen.findByText(/^This is already saved/)).toBeVisible();
    expect(saveButton()).toBeDisabled();
  });

  it("says so when saving is not allowed", async () => {
    const { retype, save } = await show();
    server.use(http.patch("*/api/v1/settings/site", () => refuse(403, "forbidden", "No")));
    await retype("Headline", "Hello");
    await save();
    expect(await screen.findByText("You are not allowed to change the guest page.")).toBeVisible();
    expect(field("Headline")).toHaveValue("Hello");
  });

  it("says so when the details cannot be read", async () => {
    createSiteHandlers();
    server.use(http.get("*/api/v1/settings/site", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(await SiteSettingsScreen());
    expect(await screen.findByText(/Couldn't load the guest page's details/)).toHaveRole("alert");
  });

  it.each([
    [true, "Online requests On", "Guests can send requests from the website."],
    [false, "Online requests Off", "The website asks guests to call instead."],
  ])(
    "says whether online requests are on (%s), with the way to the switch",
    async (on, name, text) => {
      guestFlags.mockResolvedValueOnce({ requests: on, inn: true, lounge: true });
      await show();
      const part = screen.getByRole("region", { name });
      expect(part).toHaveTextContent(text);
      expect(within(part).getByRole("link", { name: "Open Features" })).toHaveAttribute(
        "href",
        "/admin/flags",
      );
    },
  );
});
