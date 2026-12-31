import { ApiError } from "@waldo/api-client";
import { SITE_MESSAGES } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { SITE_HEADLINE } from "@/content/site";
import { siteOf } from "../testing/site-settings-api";
import {
  changedFields,
  readSite,
  savedMeanwhile,
  savedText,
  siteDraft,
  siteRefusalOf,
  unsetFacts,
} from "./site-settings";

describe("siteDraft", () => {
  it("shows what was typed over what is saved, and an unset fact as empty", () => {
    expect(siteDraft(siteOf({ phone: null }), { hours: "Bar 09:00–01:00" })).toEqual({
      headline: "Your evening starts here",
      address: "Bole Road, Addis Ababa",
      hours: "Bar 09:00–01:00",
      phone: "",
      mapUrl: "https://maps.example.com/flamingo",
      requestsPerPhoneDay: "5",
    });
  });
});

describe("readSite", () => {
  it("sends only what changed, trimmed, with the version read", () => {
    const typed = { hours: " Bar 09:00–01:00 ", phone: "+251 900 000 000 " };
    expect(readSite(typed, siteOf())).toEqual({
      body: { hours: "Bar 09:00–01:00", version: 3 },
    });
  });

  it("clears a fact left blank, and leaves alone one that was blank already", () => {
    const typed = { phone: "  ", mapUrl: " " };
    expect(changedFields(typed, siteOf({ mapUrl: null }))).toEqual(["phone"]);
    expect(readSite(typed, siteOf({ mapUrl: null }))).toEqual({
      body: { phone: null, version: 3 },
    });
  });

  it("says what is wrong with each field in the contract's words", () => {
    const typed = {
      headline: "a".repeat(121),
      mapUrl: "http://maps.example.com",
      requestsPerPhoneDay: "51",
    };
    expect(readSite(typed, siteOf())).toEqual({
      problems: {
        headline: SITE_MESSAGES.headline,
        mapUrl: SITE_MESSAGES.mapUrl,
        requestsPerPhoneDay: SITE_MESSAGES.requestsPerPhoneDay,
      },
    });
  });

  it.each(["", "0", "2.5", "-3", "five"])("refuses “%s” requests a day", (requestsPerPhoneDay) => {
    expect(readSite({ requestsPerPhoneDay }, siteOf())).toEqual({
      problems: { requestsPerPhoneDay: SITE_MESSAGES.requestsPerPhoneDay },
    });
  });

  it.each(["1", "50"])("takes %s requests a day", (requestsPerPhoneDay) => {
    expect(readSite({ requestsPerPhoneDay }, siteOf())).toEqual({
      body: { requestsPerPhoneDay: Number(requestsPerPhoneDay), version: 3 },
    });
  });
});

describe("unsetFacts", () => {
  it("lists what is not filled in, and what guests see meanwhile", () => {
    expect(unsetFacts(siteOf())).toEqual([]);
    expect(unsetFacts(siteOf({ headline: null, phone: null }))).toEqual([
      { fact: "headline", label: "Headline", meanwhile: `guests see “${SITE_HEADLINE}”` },
      { fact: "phone", label: "Phone", meanwhile: "the page shows no number to call" },
    ]);
  });
});

describe("savedMeanwhile", () => {
  it("speaks only of the typed fields that someone else saved differently", () => {
    const typed = { hours: "Bar 09:00–01:00", phone: "0911 000 000", address: "Bole" };
    const now = siteOf({ hours: "Bar 12:00–01:00", phone: null, headline: "Hello", version: 4 });
    expect(savedMeanwhile(typed, siteOf(), now)).toEqual({
      hours: "Someone else saved “Bar 12:00–01:00” meanwhile. Saving replaces it with yours.",
      phone: "Someone else cleared this meanwhile. Saving puts yours back.",
    });
  });

  it("says nothing when they saved the same", () => {
    const now = siteOf({ hours: "Bar 09:00–01:00", version: 4 });
    expect(savedMeanwhile({ hours: "Bar 09:00–01:00" }, siteOf(), now)).toEqual({});
  });
});

describe("savedText", () => {
  it("says when guests see it, and when the limit counts", () => {
    expect(savedText({ hours: "Bar 09:00–01:00", requestsPerPhoneDay: 3, version: 3 })).toBe(
      "Saved. Guests see it on their next page load.",
    );
    expect(savedText({ requestsPerPhoneDay: 3, version: 3 })).toBe(
      "Saved. It counts from the next request.",
    );
  });
});

describe("siteRefusalOf", () => {
  it("has plain words for refused and for no connection", () => {
    expect(siteRefusalOf(new ApiError(403, "forbidden", "No")).message).toBe(
      "You are not allowed to change the guest page.",
    );
    expect(siteRefusalOf(new ApiError(0, "network", "failed")).message).toMatch(
      /Can't reach the server/,
    );
  });
});
