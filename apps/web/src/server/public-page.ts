import type { PublicMenu } from "@waldo/contracts";
import { io } from "next/cache";
import { cache } from "react";
import { guestFlags } from "./feature-flags";
import {
  bookableRoomTypes,
  loungeSections,
  publicMenuRead,
  siteFacts,
  tableForCode,
} from "./public-site";

/**
 * How the public pages read what they show (EPIC-08/D18). The build has no
 * database (the Dockerfile, CI's typecheck job), and a cached read without
 * request data would run during `next build`. So each read here waits for a
 * request first (`io`): the build keeps only the page's fixed parts, and the
 * facts are read, and then cached, by the running server.
 *
 * Call them inside `<Suspense>`. React's `cache` shares one read between the
 * header, the page and the footer.
 */

/** Flamingo's facts, and which request forms a guest is offered (D7). */
export const publicSite = cache(async () => {
  await io();
  const [facts, flags] = await Promise.all([siteFacts(), guestFlags()]);
  return { facts, flags };
});

/** The room types with their rates, up to 5 minutes old. */
export const publicRooms = cache(async () => {
  await io();
  return bookableRoomTypes();
});

/** The lounge's areas to choose from, up to 5 minutes old. */
export const loungeAreas = cache(async () => {
  await io();
  return loungeSections();
});

/**
 * The menu as it is now: every menu write expires its cached copy. `null` when
 * it cannot be read, so the page around it stays and says so.
 */
export const guestMenu = cache(async (): Promise<PublicMenu | null> => {
  await io();
  try {
    return await publicMenuRead();
  } catch (error) {
    console.error("public site: reading the menu failed", error);
    return null;
  }
});

/** What a table's QR code opens. `unread`: the read failed, so nobody knows if the code is good. */
export type GuestTable =
  | { state: "live"; label: string }
  | { state: "outOfDate" }
  | { state: "unread" };

/** The table of a QR code, never cached, so a replaced code stops at once (D19). */
export const guestTable = cache(async (qrCode: string): Promise<GuestTable> => {
  await io();
  try {
    const table = await tableForCode(qrCode);
    return table ? { state: "live", label: table.label } : { state: "outOfDate" };
  } catch (error) {
    console.error("public site: reading a table failed", error);
    return { state: "unread" };
  }
});
