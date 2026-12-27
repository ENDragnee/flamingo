import type { Db, Tx } from "@waldo/db";

/** `VenueSettings`' column defaults, for an installation that has no row yet. */
const DEFAULTS = {
  timezone: "Africa/Addis_Ababa",
  checkInTime: "14:00",
  checkOutTime: "11:00",
  version: 0,
};

/** What the inn reads of the venue settings: its time zone and its times (EPIC-06/D3, D6). */
export interface InnSettingsRow {
  timezone: string;
  checkInTime: string;
  checkOutTime: string;
  version: number;
}

export async function innSettings(db: Db | Tx): Promise<InnSettingsRow> {
  const row = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, checkInTime: true, checkOutTime: true, version: true },
  });
  return row ?? DEFAULTS;
}
