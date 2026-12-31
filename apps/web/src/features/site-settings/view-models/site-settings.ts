import { ApiError, type SiteSettings, type UpdateSiteSettings } from "@waldo/api-client";
import { updateSiteSettingsSchema } from "@waldo/contracts";
import { SITE_HEADLINE } from "@/content/site";
import { refusalOf, type Refusal } from "@/shared/api-refusal";

/** What admin edits on "Guest page" (EPIC-08/D17), in the order it is shown. */
export const SITE_FACTS = ["headline", "address", "hours", "phone", "mapUrl"] as const;
export type SiteFact = (typeof SITE_FACTS)[number];
export type SiteField = SiteFact | "requestsPerPhoneDay";

export const FIELD_LABEL = {
  headline: "Headline",
  address: "Address",
  hours: "Opening hours",
  phone: "Phone",
  mapUrl: "Map link",
  requestsPerPhoneDay: "Requests from one phone in 24 hours",
} as const satisfies Record<SiteField, string>;

/** The fields as typed. An unset fact is empty. */
export type SiteDraft = Readonly<Record<SiteField, string>>;
/** Only the fields that were typed in: the others keep following what is saved. */
export type Typed = Partial<SiteDraft>;
/** A line of text for each field it is about. */
export type FieldTexts = Partial<Record<SiteField, string>>;

const FIELDS: readonly SiteField[] = [...SITE_FACTS, "requestsPerPhoneDay"];

const textOf = (settings: SiteSettings, field: SiteField): string => String(settings[field] ?? "");

/** The form: what was typed, over what is saved. */
export const siteDraft = (settings: SiteSettings, typed: Typed): SiteDraft => ({
  headline: typed.headline ?? textOf(settings, "headline"),
  address: typed.address ?? textOf(settings, "address"),
  hours: typed.hours ?? textOf(settings, "hours"),
  phone: typed.phone ?? textOf(settings, "phone"),
  mapUrl: typed.mapUrl ?? textOf(settings, "mapUrl"),
  requestsPerPhoneDay: typed.requestsPerPhoneDay ?? textOf(settings, "requestsPerPhoneDay"),
});

/** The typed fields that say something else than what is saved. Spaces around a text don't count. */
export const changedFields = (typed: Typed, saved: SiteSettings): SiteField[] =>
  FIELDS.filter((field) => {
    const text = typed[field];
    return text !== undefined && text.trim() !== textOf(saved, field);
  });

/**
 * The change to send, checked with the contract's own schema, or what is wrong
 * with it. Only changed fields go, so a save never touches the others; a blank
 * fact goes as `null`, which clears it.
 */
export function readSite(
  typed: Typed,
  saved: SiteSettings,
): { body: UpdateSiteSettings } | { problems: FieldTexts } {
  const change = Object.fromEntries(
    changedFields(typed, saved).map((field) => {
      const text = typed[field]!.trim();
      if (field !== "requestsPerPhoneDay") return [field, text || null];
      return [field, /^\d+$/.test(text) ? Number(text) : Number.NaN];
    }),
  );
  const read = updateSiteSettingsSchema.safeParse({ ...change, version: saved.version });
  if (read.success) return { body: read.data as UpdateSiteSettings };
  const problems: FieldTexts = {};
  for (const { path, message } of read.error.issues) problems[path[0] as SiteField] ??= message;
  return { problems };
}

/** What guests see in place of a fact that is not filled in (spec "Details not filled in yet"). */
const MEANWHILE: Readonly<Record<SiteFact, string>> = {
  headline: `guests see “${SITE_HEADLINE}”`,
  address: "the page leaves it out",
  hours: "the page leaves them out",
  phone: "the page shows no number to call",
  mapUrl: "the page has no link to a map",
};

/** The facts still unset, as saved. */
export const unsetFacts = (saved: SiteSettings) =>
  SITE_FACTS.filter((fact) => !saved[fact]).map((fact) => ({
    fact,
    label: FIELD_LABEL[fact],
    meanwhile: MEANWHILE[fact],
  }));

/** What to say at a field that was typed in here and saved by someone else meanwhile. */
export function savedMeanwhile(typed: Typed, before: SiteSettings, now: SiteSettings): FieldTexts {
  const texts: FieldTexts = {};
  for (const field of changedFields(typed, now)) {
    if (textOf(before, field) === textOf(now, field)) continue;
    const theirs = textOf(now, field);
    texts[field] = theirs
      ? `Someone else saved “${theirs}” meanwhile. Saving replaces it with yours.`
      : "Someone else cleared this meanwhile. Saving puts yours back.";
  }
  return texts;
}

export const ALREADY_SAVED = "This is already saved. Guests see it on their next page load.";

/** What to say once `body` is saved. The limit is not something guests see. */
export const savedText = ({ version: _version, ...change }: UpdateSiteSettings): string =>
  Object.keys(change).every((field) => field === "requestsPerPhoneDay")
    ? "Saved. It counts from the next request."
    : "Saved. Guests see it on their next page load.";

/** Why a save was refused, in words for admin. Field messages come under the same names as the form's. */
export function siteRefusalOf(error: unknown): Refusal {
  if (error instanceof ApiError && error.code === "forbidden") {
    return { message: "You are not allowed to change the guest page.", fields: {} };
  }
  return refusalOf(error, {
    changedElsewhere:
      "Someone else changed the venue's settings meanwhile, so this is not saved yet. What you typed is still here: check it, then save again.",
    notFound: "The guest page's details can't be found. Reload the page.",
  });
}
