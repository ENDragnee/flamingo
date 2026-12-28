import type { VenueQrCodeDeps } from "@waldo/api";

/**
 * The tables' QR codes, listed and replaced (FEATURE-0806), wired from
 * `@waldo/core/venue`. `undefined` until then, so the routes answer
 * `unavailable`.
 */
export const qrCodes: VenueQrCodeDeps | undefined = undefined;
