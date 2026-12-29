import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/** What the site settings read of `VenueSettings` (EPIC-08/D17). */
export interface SiteSettingsRow {
  siteHeadline: string | null;
  siteAddress: string | null;
  siteHours: string | null;
  sitePhone: string | null;
  siteMapUrl: string | null;
  publicRequestsPerPhoneDay: number;
  version: number;
}

/** The columns' defaults, for an installation that has no settings row yet. */
const DEFAULTS: SiteSettingsRow = {
  siteHeadline: null,
  siteAddress: null,
  siteHours: null,
  sitePhone: null,
  siteMapUrl: null,
  publicRequestsPerPhoneDay: 5,
  version: 0,
};

const SITE_SELECT = {
  siteHeadline: true,
  siteAddress: true,
  siteHours: true,
  sitePhone: true,
  siteMapUrl: true,
  publicRequestsPerPhoneDay: true,
  version: true,
} as const;

export async function siteSettingsRow(db: Db | Tx): Promise<SiteSettingsRow> {
  const row = await db.venueSettings.findUnique({ where: { id: 1 }, select: SITE_SELECT });
  return row ?? DEFAULTS;
}

/** Creates the one settings row with its defaults when there is none. */
export async function ensureSettingsRow(tx: Tx): Promise<void> {
  await tx.venueSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** The columns a site edit may change; a column left out keeps its value. */
export type SiteSettingsChange = Partial<Omit<SiteSettingsRow, "version">>;

/** Writes `change` while the row still has `version`, and bumps it (DEC-0020). */
export function updateSiteSettingsRow(
  tx: Tx,
  version: number,
  change: SiteSettingsChange,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.venueSettings, {
    where: { id: 1, version },
    data: { ...change, version: { increment: 1 } },
  });
}
