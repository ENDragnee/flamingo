import type { VenueQrCodeDeps } from "@waldo/api";
import { listTableQrCodes, replaceTableQrCode } from "@waldo/core/venue";
import { ok } from "@waldo/shared";
import { env } from "@/env";
import { contextFor } from "@/server/context";

/**
 * The address the app is served at, as the tables' QR links carry it
 * (EPIC-08/D19; ARCH-006 §8).
 */
const origin = new URL(env.BETTER_AUTH_URL).origin;

/** The tables' QR codes, listed and replaced (FEATURE-0806), from `@waldo/core/venue`. */
export const qrCodes: VenueQrCodeDeps = {
  list: async (actor, headers) => ok(await listTableQrCodes(contextFor(actor, headers), origin)),
  replace: (actor, id, input, headers) =>
    replaceTableQrCode(contextFor(actor, headers), id, input, origin),
};
