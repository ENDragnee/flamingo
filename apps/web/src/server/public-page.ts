import { io } from "next/cache";
import { cache } from "react";
import { guestFlags } from "./feature-flags";
import { bookableRoomTypes, siteFacts } from "./public-site";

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
