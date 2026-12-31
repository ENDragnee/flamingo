import type { NotificationView } from "@waldo/contracts";
import { newestFirst } from "@/shared/live-payloads";
import { refusalOf } from "@/shared/api-refusal";
import { screenForPath } from "@/shared/staff-navigation";

/** How many show before "Show all": more would push the work off a phone. */
export const SHOWN = 2;

/** What the signed-in person may open. */
export interface Opens {
  /** Paths of the screens their role opens (`CurrentStaff.screens`). */
  screens: readonly string[];
  /** They open tabs, and so bills, without having the floor (`CurrentStaff.opensTabs`). */
  opensTabs: boolean;
}

/** A dismissed notification that keeps its place in the list for a moment. */
export interface Held {
  notification: NotificationView;
  /** The server has answered. */
  done: boolean;
}

/** The inbox with the held notifications in the places they had. */
export function rowsOf(
  inbox: readonly NotificationView[],
  held: readonly Held[],
): NotificationView[] {
  const gone = held
    .map(({ notification }) => notification)
    .filter(({ id }) => !inbox.some((one) => one.id === id));
  return gone.length === 0 ? [...inbox] : [...inbox, ...gone].sort(newestFirst);
}

/**
 * The pages below a screen that notifications open, and who may: a bill opens
 * for whoever has the floor or opens tabs, as `requireBillScreen` decides, a
 * closed day for whoever has the cashier's screen, a booking for whoever has
 * Bookings, and a table's QR code for whoever has Tables. A test fails when a page like this is built and not listed here.
 */
export const DETAIL_PAGES: readonly { path: RegExp; opens: (person: Opens) => boolean }[] = [
  {
    path: /^\/floor\/bills\/[^/?#]+$/,
    opens: ({ screens, opensTabs }) => opensTabs || screens.includes("/floor"),
  },
  {
    path: /^\/cashier\/days\/[^/?#]+$/,
    opens: ({ screens }) => screens.includes("/cashier"),
  },
  {
    path: /^\/bookings\/[^/?#]+$/,
    opens: ({ screens }) => screens.includes("/bookings"),
  },
  {
    path: /^\/admin\/tables\/qr-codes\/[^/?#]+$/,
    opens: ({ screens }) => screens.includes("/admin/tables"),
  },
];

/**
 * Where a notification leads for this person, or `null` when there is nothing
 * to open, as they may not see its screen (a cashier and a bill). A page not
 * built yet under a screen they have leads to that screen; a query stays on
 * the link (`/stock?item={id}`).
 */
export function destination(href: string | null, person: Opens): string | null {
  if (!href) return null;
  const path = href.split(/[?#]/)[0]!;
  const detail = DETAIL_PAGES.find((page) => page.path.test(path));
  if (detail) return detail.opens(person) ? href : null;
  const screen = screenForPath(path);
  if (!screen || !person.screens.includes(screen.path)) return null;
  return screen.path === path ? href : screen.path;
}

/** A "Dismiss" that did not go through. */
export const dismissRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This notification was already dismissed.",
    notFound: "This notification is no longer here.",
  });
