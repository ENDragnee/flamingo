import type {
  PublicMenu,
  PublicRoomType,
  PublicSection,
  PublicTable,
  SiteSettingsPublic,
} from "@waldo/contracts";
import { publicRoomTypes } from "@waldo/core/inn";
import { publicMenu } from "@waldo/core/menu";
import { publicSiteSettings } from "@waldo/core/settings";
import { publicSections, publicTable } from "@waldo/core/venue";
import { cacheLife, cacheTag } from "next/cache";
import { MENU_CACHE_TAG, SITE_CACHE_TAG } from "./cache";
import { db } from "./db";
import { menuCache } from "./menu-cache";

/**
 * What the public pages read (EPIC-08/D18), each part cached as the design
 * says. A guest has no session, so nothing here reads one, and each read
 * answers its own public contract (D20).
 *
 * | Read | Cache | Made fresh by |
 * | --- | --- | --- |
 * | `publicMenuRead` | `menu` tag, 30 s stale, 5 min revalidate, 1 h expire | every menu write (`{ kind: "menu" }`) |
 * | `siteFacts` | `site` tag, `hours` | `PATCH /settings/site` (`{ kind: "site" }`) |
 * | `bookableRoomTypes`, `loungeSections` | 5 min revalidate, no tag | their age; the forms check the database anyway (D4) |
 * | `tableForCode` | not cached: call it inside `<Suspense>` | — |
 *
 * `appCache.invalidate` (`./cache`) expires the tags with `{ expire: 0 }`,
 * the menu's after the Redis menu's generation is bumped, so the next load
 * shows a sold-out item or new hours.
 */

/** The menu for `/menu` and `/t/[qrCode]`, over the Redis menu when Redis is on (ARCH-006 §4). */
export async function publicMenuRead(): Promise<PublicMenu> {
  "use cache";
  cacheTag(MENU_CACHE_TAG);
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  return publicMenu(db, menuCache);
}

/** The five facts the public layout and home page show, `null` while unset (D17). */
export async function siteFacts(): Promise<SiteSettingsPublic> {
  "use cache";
  cacheTag(SITE_CACHE_TAG);
  cacheLife("hours");
  return publicSiteSettings(db);
}

/** The room types with a live room, for the home page's rooms and the room form (D4, D17). */
export async function bookableRoomTypes(): Promise<PublicRoomType[]> {
  "use cache";
  cacheLife({ revalidate: 300 });
  return publicRoomTypes(db);
}

/** The live sections, for the lounge form's "Any area" list (D4). */
export async function loungeSections(): Promise<PublicSection[]> {
  "use cache";
  cacheLife({ revalidate: 300 });
  return publicSections(db);
}

/**
 * The table page's table (D19): `{ label }` for a live table's current
 * code, else `null` ("This QR code is out of date"). Not cached, so a
 * replaced code stops at once; one indexed query.
 */
export function tableForCode(qrCode: string): Promise<PublicTable | null> {
  return publicTable(db, qrCode);
}
