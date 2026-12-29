import {
  SITE_MESSAGES,
  siteSettingsPublicSchema,
  siteSettingsSchema,
  type SiteSettingsView,
} from "@waldo/contracts";
import { revalidateTag } from "next/cache";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { siteFacts } from "@/server/public-site";
import { auditEntries, get, patch, signedInStaff } from "./helpers";
import { dataOf, errorOf } from "./menu-helpers";

/**
 * The site settings (FEATURE-0805, tasks 5.3 and 5.4; EPIC-08/D17, D18):
 * `GET` and `PATCH /api/v1/settings/site` on `settings.site.manage`, and the
 * public pages' cached facts (`siteFacts` in `public-site.ts`). Next's
 * `use cache` is not active under Vitest, so the read goes to the database;
 * what a save does to Next's cache is checked as the `site` tag expired
 * with `{ expire: 0 }`, after the save has committed.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  revalidateTag: vi.fn(),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "site-boss@example.et");
const frontDesk = await signedInStaff("front_desk", "site-desk@example.et");

const PATH = "/api/v1/settings/site";
const read = async () => dataOf<SiteSettingsView>(await get(PATH, admin.cookie));
const save = (body: Record<string, unknown>, cookie = admin.cookie) => patch(PATH, body, cookie);
const fieldsOf = async (response: Response) =>
  (await errorOf(response)).details as { fields: { field: string; messages: string[] }[] };

/** The stored hours as a separate connection reads them, once the tag is expired. */
let seenAtExpiry: Promise<string | null> | undefined;
beforeEach(() => {
  seenAtExpiry = undefined;
  vi.mocked(revalidateTag).mockReset();
  vi.mocked(revalidateTag).mockImplementation((tag) => {
    if (tag !== "site") return;
    seenAtExpiry = db.venueSettings
      .findUniqueOrThrow({ where: { id: 1 }, select: { siteHours: true } })
      .then(({ siteHours }) => siteHours);
  });
});

describe("reading the site settings", () => {
  it("answers the defaults before anything is set", async () => {
    const response = await get(PATH, admin.cookie);
    expect(response.status).toBe(200);
    const settings = await dataOf<SiteSettingsView>(response);
    expect(siteSettingsSchema.parse(settings)).toEqual(settings);
    expect(settings).toMatchObject({
      headline: null,
      address: null,
      hours: null,
      phone: null,
      mapUrl: null,
      requestsPerPhoneDay: 5,
    });
  });
});

describe(`Admin changes the opening hours, Redis ${env.REDIS_ENABLED ? "on" : "off"}`, () => {
  it("saves, audits, expires the site tag after commit, and the next read shows the new hours", async () => {
    const before = await read();
    expect((await siteFacts()).hours).toBe(before.hours);

    const hours = "Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00";
    const response = await save({ hours, version: before.version });
    expect(response.status).toBe(200);
    const saved = await dataOf<SiteSettingsView>(response);
    expect(saved).toMatchObject({ hours, version: before.version + 1 });

    // Cleared once committed: another connection already reads the new hours.
    expect(revalidateTag).toHaveBeenCalledWith("site", { expire: 0 });
    expect(await seenAtExpiry).toBe(hours);

    const facts = await siteFacts();
    expect(siteSettingsPublicSchema.parse(facts)).toEqual(facts);
    expect(facts.hours).toBe(hours);
    expect(Object.keys(facts).sort()).toEqual(["address", "headline", "hours", "mapUrl", "phone"]);

    const entries = await auditEntries("settings.site-changed", admin.id);
    expect(entries.at(-1)).toMatchObject({
      entityType: "settings",
      entityId: "site",
      before: { hours: before.hours, requestsPerPhoneDay: before.requestsPerPhoneDay },
      after: { hours, requestsPerPhoneDay: before.requestsPerPhoneDay },
    });
  });

  it("refuses a stale version: nothing saved, audited or expired", async () => {
    const current = await read();
    const entries = (await auditEntries("settings.site-changed", admin.id)).length;

    const stale = await save({ hours: "Closed", version: current.version - 1 });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect((await read()).hours).toBe(current.hours);
    expect(await auditEntries("settings.site-changed", admin.id)).toHaveLength(entries);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});

describe("what a save changes", () => {
  it("keeps a fact left out, clears one sent blank or null, and sets the per-phone limit", async () => {
    const start = await read();
    const set = await dataOf<SiteSettingsView>(
      await save({
        headline: "  Flamingo, Bole  ",
        address: "Bole Road, Addis Ababa",
        phone: "+251 911 234 567",
        mapUrl: "https://maps.example.et/flamingo",
        requestsPerPhoneDay: 8,
        version: start.version,
      }),
    );
    expect(set).toMatchObject({
      headline: "Flamingo, Bole",
      address: "Bole Road, Addis Ababa",
      hours: start.hours,
      phone: "+251 911 234 567",
      mapUrl: "https://maps.example.et/flamingo",
      requestsPerPhoneDay: 8,
    });
    const stored = await db.venueSettings.findUniqueOrThrow({ where: { id: 1 } });
    expect(stored.publicRequestsPerPhoneDay).toBe(8);

    const cleared = await dataOf<SiteSettingsView>(
      await save({ headline: "   ", address: null, version: set.version }),
    );
    expect(cleared).toMatchObject({
      headline: null,
      address: null,
      phone: "+251 911 234 567",
      requestsPerPhoneDay: 8,
    });
    expect(await siteFacts()).toMatchObject({ headline: null, address: null });
  });
});

describe("the refusals", () => {
  it("refuses texts over their limits and a map link that is not https://", async () => {
    const { version } = await read();
    const cases: [Record<string, unknown>, string, string][] = [
      [{ headline: "x".repeat(121) }, "headline", SITE_MESSAGES.headline],
      [{ address: "x".repeat(301) }, "address", SITE_MESSAGES.address],
      [{ hours: "x".repeat(301) }, "hours", SITE_MESSAGES.hours],
      [{ phone: "1".repeat(41) }, "phone", SITE_MESSAGES.phone],
      [{ mapUrl: "http://maps.example.et/flamingo" }, "mapUrl", SITE_MESSAGES.mapUrl],
      [{ mapUrl: `https://${"x".repeat(500)}` }, "mapUrl", SITE_MESSAGES.mapUrlTooLong],
      [{ requestsPerPhoneDay: 0 }, "requestsPerPhoneDay", SITE_MESSAGES.requestsPerPhoneDay],
      [{ requestsPerPhoneDay: 51 }, "requestsPerPhoneDay", SITE_MESSAGES.requestsPerPhoneDay],
    ];
    for (const [body, field, message] of cases) {
      const response = await save({ ...body, version });
      expect({ field, status: response.status }).toEqual({ field, status: 422 });
      const { fields } = await fieldsOf(response);
      expect({ field, messages: fields.find((entry) => entry.field === field)?.messages }).toEqual({
        field,
        messages: expect.arrayContaining([message]),
      });
    }
    expect((await read()).version).toBe(version);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("accepts the longest texts", async () => {
    const { version } = await read();
    const response = await save({
      headline: "h".repeat(120),
      address: "a".repeat(300),
      hours: "o".repeat(300),
      phone: "1".repeat(40),
      mapUrl: `https://${"m".repeat(492)}`,
      requestsPerPhoneDay: 50,
      version,
    });
    expect(response.status).toBe(200);
  });

  it("Front desk edits the site: refused, and front desk cannot read it either", async () => {
    const { version, hours } = await read();
    const refused = await save({ hours: "Open all night", version }, frontDesk.cookie);
    expect(refused.status).toBe(403);
    expect((await get(PATH, frontDesk.cookie)).status).toBe(403);
    expect((await read()).hours).toBe(hours);
    expect(await auditEntries("settings.site-changed", frontDesk.id)).toHaveLength(0);
  });
});
