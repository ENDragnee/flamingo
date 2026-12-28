import { z } from "zod";

/**
 * The public site (EPIC-08 public-site spec, design.md D17 to D20): the
 * facts admin edits, what each public read answers, and the tables' QR
 * codes. Each public read has its own strict contract, so a field added to
 * a staff view never reaches a guest (D20).
 */

const when = z.iso.datetime({ offset: true });
const version = z.int().nonnegative();

/** The longest each site fact may be (D17, `venue_settings_site_texts`). */
export const SITE_TEXT_LIMITS = {
  headline: 120,
  address: 300,
  hours: 300,
  phone: 40,
  mapUrl: 500,
} as const;
/** The per-phone limit's range (D5, `venue_settings_requests_per_phone`). */
export const MIN_REQUESTS_PER_PHONE_DAY = 1;
export const MAX_REQUESTS_PER_PHONE_DAY = 50;

/** What admin is told for each refused site field (D17). */
export const SITE_MESSAGES = {
  headline: "Keep the headline under 120 characters",
  address: "Keep the address under 300 characters",
  hours: "Keep the opening hours under 300 characters",
  phone: "Keep the phone number under 40 characters",
  mapUrl: "Enter a link that starts with https://",
  mapUrlTooLong: "Keep the map link under 500 characters",
  requestsPerPhoneDay: "Choose from 1 to 50 requests a day",
} as const;

// ── The site facts (D17) ─────────────────────────────────────────────────

const facts = {
  headline: z.string().nullable(),
  address: z.string().nullable(),
  hours: z.string().nullable(),
  phone: z.string().nullable(),
  mapUrl: z.string().nullable(),
};

/** The five facts as the public pages show them; `null` while unset, and then left out. */
export const siteSettingsPublicSchema = z.strictObject(facts).meta({ id: "PublicSiteSettings" });
export type SiteSettingsPublic = z.infer<typeof siteSettingsPublicSchema>;

/** `GET /settings/site` (`settings.site.manage`): the facts and the per-phone limit. */
export const siteSettingsSchema = z
  .object({
    ...facts,
    /** `VenueSettings.publicRequestsPerPhoneDay` (D5). */
    requestsPerPhoneDay: z.int(),
    version: z.int(),
  })
  .meta({ id: "SiteSettings" });
export type SiteSettingsView = z.infer<typeof siteSettingsSchema>;

/** A fact as admin types it: trimmed, at most `max`; blank clears it (the use case stores `null`). */
const fact = (max: number, message: string) => z.string().trim().max(max, message).nullable();

/**
 * `PATCH /settings/site` (D17), version-checked on `VenueSettings`
 * (DEC-0020). A fact left out keeps its value; `null` or blank clears it.
 */
export const updateSiteSettingsSchema = z
  .object({
    headline: fact(SITE_TEXT_LIMITS.headline, SITE_MESSAGES.headline).optional(),
    address: fact(SITE_TEXT_LIMITS.address, SITE_MESSAGES.address).optional(),
    hours: fact(SITE_TEXT_LIMITS.hours, SITE_MESSAGES.hours).optional(),
    phone: fact(SITE_TEXT_LIMITS.phone, SITE_MESSAGES.phone).optional(),
    mapUrl: fact(SITE_TEXT_LIMITS.mapUrl, SITE_MESSAGES.mapUrlTooLong)
      .refine((value) => value === null || value === "" || /^https:\/\/\S+$/.test(value), {
        message: SITE_MESSAGES.mapUrl,
      })
      .optional(),
    requestsPerPhoneDay: z
      .int(SITE_MESSAGES.requestsPerPhoneDay)
      .min(MIN_REQUESTS_PER_PHONE_DAY, SITE_MESSAGES.requestsPerPhoneDay)
      .max(MAX_REQUESTS_PER_PHONE_DAY, SITE_MESSAGES.requestsPerPhoneDay)
      .optional(),
    version,
  })
  .meta({ id: "UpdateSiteSettings" });
export type UpdateSiteSettings = z.infer<typeof updateSiteSettingsSchema>;

// ── The public reads (D18 to D20) ────────────────────────────────────────

/** A live serve as a guest sees it: its name and price, nothing else. */
const publicServeSchema = z.strictObject({ name: z.string(), price: z.int() });

/** An item a guest sees: no station, no hidden item (D20). */
export const publicMenuItemSchema = z
  .strictObject({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    tags: z.array(z.string()),
    soldOut: z.boolean(),
    serves: z.array(publicServeSchema),
  })
  .meta({ id: "PublicMenuItem" });
export type PublicMenuItem = z.infer<typeof publicMenuItemSchema>;

const publicCategoryFields = {
  id: z.uuid(),
  name: z.string(),
  items: z.array(publicMenuItemSchema),
};

/** `menu.publicMenu` (D18, D20): top-level categories in order, each with its sub-categories. */
export const publicMenuSchema = z
  .strictObject({
    categories: z.array(
      z.strictObject({
        ...publicCategoryFields,
        children: z.array(z.strictObject(publicCategoryFields)),
      }),
    ),
  })
  .meta({ id: "PublicMenu" });
export type PublicMenu = z.infer<typeof publicMenuSchema>;

/** `venue.publicTable` (D19): a live table's label for its current code, nothing else. */
export const publicTableSchema = z.strictObject({ label: z.string() }).meta({ id: "PublicTable" });
export type PublicTable = z.infer<typeof publicTableSchema>;

/** `inn.publicRoomTypes` (D4, D17): a type with at least one live room. */
export const publicRoomTypeSchema = z
  .strictObject({
    id: z.uuid(),
    name: z.string(),
    maxGuests: z.int(),
    /** Santim a night, shown "from 2,400 ETB a night" (DEC-0007). */
    nightlyRate: z.int(),
    description: z.string().nullable(),
  })
  .meta({ id: "PublicRoomType" });
export type PublicRoomType = z.infer<typeof publicRoomTypeSchema>;

/** `venue.publicSections` (D4): a live section a guest may prefer. */
export const publicSectionSchema = z
  .strictObject({ id: z.uuid(), name: z.string() })
  .meta({ id: "PublicSection" });
export type PublicSection = z.infer<typeof publicSectionSchema>;

// ── Table QR codes (D19) ─────────────────────────────────────────────────

/**
 * A live table's QR link, for printing (`venue.table.manage` only). The
 * link is `{origin}/t/{qrCode}`, `origin` being `BETTER_AUTH_URL`'s.
 */
export const tableQrCodeSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    section: z.object({ id: z.uuid(), name: z.string() }),
    link: z.url(),
    qrIssuedAt: when,
    /** Send it back to replace the code (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "TableQrCode" });
export type TableQrCode = z.infer<typeof tableQrCodeSchema>;

/** `POST /venue/tables/{id}/qr-code`: a new code for a live table, version-checked. */
export const replaceTableQrCodeSchema = z.object({ version }).meta({ id: "ReplaceTableQrCode" });
export type ReplaceTableQrCode = z.infer<typeof replaceTableQrCodeSchema>;
