import type { SiteSettingsDeps } from "@waldo/api";

/**
 * The public site's facts and the per-phone limit, read and saved
 * (FEATURE-0805), wired from `@waldo/core/settings`. `undefined` until
 * then, so the routes answer `unavailable`.
 */
export const site: SiteSettingsDeps | undefined = undefined;
