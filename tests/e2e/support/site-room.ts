/**
 * The home page's own room type, for "Room rates on the home page". The page
 * reads the room types once every 5 minutes at most, and no write refreshes
 * them sooner (EPIC-08/D18), so a type a test adds may not show in time.
 * `reset-database.ts` adds this one, with a room, before the server starts:
 * it is in every read. No test changes it or books its room.
 */
export const SITE_ROOM = {
  type: "Standard (home page)",
  maxGuests: 2,
  /** Santim a night: 2,400 ETB. */
  nightlyRate: 240_000,
  number: "SITE",
  floor: 9,
} as const;
