import type { RequestKind, SiteSettingsPublic } from "@waldo/contracts";
import { etb, santim } from "@waldo/shared";

/** What the public pages decide from the site's facts and flags; no React. */

/** The flags the public site reads, as a guest sees them (EPIC-08/D7). */
export interface GuestFlags {
  requests: boolean;
  inn: boolean;
  lounge: boolean;
}

export interface SiteLink {
  href: string;
  label: string;
}

/** Whether a guest may ask for one: each needs `requests` and its own module on (D7). */
export const isOffered = ({ requests, inn, lounge }: GuestFlags, kind: RequestKind): boolean =>
  requests && (kind === "room" ? inn : lounge);

/** The request pages a guest is offered. */
export function bookingLinks(flags: GuestFlags): SiteLink[] {
  return [
    ...(isOffered(flags, "room") ? [{ href: "/request/room", label: "Book a room" }] : []),
    ...(isOffered(flags, "lounge") ? [{ href: "/request/lounge", label: "Book a table" }] : []),
  ];
}

/** A phone as a `tel:` link: dialled with its digits, whatever else was typed (D17). */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  return `tel:${phone.trim().startsWith("+") ? "+" : ""}${digits}`;
}

/** Where on the home page the request links are. */
export const BOOKING_ID = "book";

/**
 * The headline's second button: to both request links, or straight to the only
 * one. With none, "Call us", when there is a number to call (D17).
 */
export function bookingAction(links: SiteLink[], phone: string | null): SiteLink | null {
  if (links.length > 1) return { href: `#${BOOKING_ID}`, label: "Book a room or table" };
  if (links[0]) return links[0];
  const href = phone && telHref(phone);
  return href ? { href, label: "Call us" } : null;
}

/** "from 2,400 ETB a night": cents show only when there are some. */
export function rateFrom(nightlyRate: number): string {
  return `from ${etb(santim(nightlyRate)).replace(".00 ", " ")} a night`;
}

export function guestsUpTo(maxGuests: number): string {
  return maxGuests === 1 ? "For 1 guest" : `Up to ${maxGuests} guests`;
}

/** True when the footer has something to say; a fact that is not set is left out. */
export function hasContact({ address, mapUrl, hours, phone }: SiteSettingsPublic): boolean {
  return Boolean(address || mapUrl || hours || phone);
}

/** The hours as admin typed them, each part ("Kitchen 07:00–22:00") on a line of its own. */
export function hoursLines(hours: string): string[] {
  return [...new Set(hours.split(/[·\n]/).map((part) => part.trim()))].filter(Boolean);
}
