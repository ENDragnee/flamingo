import type { NotificationsModuleDeps } from "@waldo/api";
import { dismissNotification, listNotifications } from "@waldo/core/staff";
import { contextFor } from "@/server/context";
import { inboxCache } from "@/server/cache";

/** The notifications module's use cases for `@waldo/api` (EPIC-11/D5): the caller's own inbox. */
export const notifications: NotificationsModuleDeps = {
  // Read through each person's cached inbox (`inboxCache`, ARCH-006 §4).
  list: (actor) => inboxCache.read(actor.id, () => listNotifications(contextFor(actor))),
  dismiss: (actor, id, headers) => dismissNotification(contextFor(actor, headers), id),
};
