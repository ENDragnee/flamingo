/**
 * What admin tells guests about Flamingo (EPIC-08/D17, D22). Routes import the
 * slice from here; the rest stays internal (ARCH-007 §1). The guests' own pages
 * are in `features/public-site/`.
 */
export { SiteSettingsScreen } from "./components/site-settings-screen";
