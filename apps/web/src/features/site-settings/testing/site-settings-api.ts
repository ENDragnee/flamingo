import { configureApiClient, type SiteSettings, type UpdateSiteSettings } from "@waldo/api-client";
import { updateSiteSettingsSchema } from "@waldo/contracts";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";

/** Flamingo with every fact filled in. */
export const siteOf = (settings: Partial<SiteSettings> = {}): SiteSettings => ({
  headline: "Your evening starts here",
  address: "Bole Road, Addis Ababa",
  hours: "Bar 10:00–01:00",
  phone: "+251 900 000 000",
  mapUrl: "https://maps.example.com/flamingo",
  requestsPerPhoneDay: 5,
  version: 3,
  ...settings,
});

/** The site settings (EPIC-08/D17), with what was sent and what others did. */
export function createSiteHandlers(initial = siteOf()) {
  configureApiClient("http://localhost/api/v1");
  let settings = initial;
  let losesNextAnswer = false;
  const received: UpdateSiteSettings[] = [];
  return {
    received,
    /** Someone else saves: these fields, or with none another setting of the venue's. */
    changeElsewhere: (change: Partial<SiteSettings> = {}) => {
      settings = { ...settings, ...change, version: settings.version + 1 };
    },
    /** The next save goes through, but its answer never arrives. */
    loseNextAnswer: () => {
      losesNextAnswer = true;
    },
    handlers: [
      http.get("*/api/v1/settings/site", () => HttpResponse.json({ data: settings })),
      http.patch("*/api/v1/settings/site", async ({ request }) => {
        const body = (await request.json()) as UpdateSiteSettings;
        received.push(body);
        const read = updateSiteSettingsSchema.safeParse(body);
        if (!read.success) return refuse(422, "validation", "Some fields are not valid");
        const { version, ...change } = body;
        if (version !== settings.version) return changed();
        settings = { ...settings, ...change, version: version + 1 };
        if (losesNextAnswer) {
          losesNextAnswer = false;
          return HttpResponse.error();
        }
        return HttpResponse.json({ data: settings });
      }),
    ],
  };
}
