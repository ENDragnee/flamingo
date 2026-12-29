import type { PublicRoomType } from "@waldo/contracts";
import type { Db } from "@waldo/db";
import { roomTypeRows } from "../repositories/rooms";

/**
 * The room types a guest may ask for (EPIC-08/D4, D17, D20): each type with
 * at least one live room (out of order included, as the type's count is),
 * by name, as `{ id, name, maxGuests, nightlyRate, description }` only. A
 * type with no live room is left out. A guest has no actor, so there is no
 * access check.
 */
export async function publicRoomTypes(db: Db): Promise<PublicRoomType[]> {
  const types = await roomTypeRows(db);
  return types
    .filter(({ rooms }) => rooms > 0)
    .map(({ id, name, maxGuests, nightlyRate, description }) => ({
      id,
      name,
      maxGuests,
      nightlyRate,
      description,
    }));
}
