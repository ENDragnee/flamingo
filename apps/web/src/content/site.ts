/**
 * The public site's copy and photos (EPIC-08/D17). They change with a
 * redesign, not daily, so they are reviewed and shipped like code. What admin
 * edits (address, hours, phone, headline) is in the settings, and rates come
 * from the room types; neither is written here.
 *
 * A photo still marked `placeholder` makes `pnpm build` print a warning that
 * names it (`scripts/warn-placeholders.mjs`). To replace one, put the real
 * photo in `public/site/`, set its size and alternative text, and remove the
 * mark. This file has no imports, so that script can load it as it is.
 */

export interface SitePhoto {
  /** Its path under `public/`. */
  src: string;
  /** What the photo shows, for someone who cannot see it. */
  alt: string;
  /** The file's own size in pixels, so the page keeps its place while it loads. */
  width: number;
  height: number;
  /** A stand-in, not yet Flamingo's own photo. */
  placeholder?: true;
}

export interface SiteArea {
  title: string;
  text: string;
  photo: SitePhoto;
}

/** Shown while admin has entered no headline of their own. */
export const SITE_HEADLINE = "Bar, lounge, restaurant and rooms, all in one place";

export const SITE_AREAS = {
  barAndLounge: {
    title: "Bar and lounge",
    text: "Beer, cocktails, coffee and traditional tej. Sit at the bar, or reserve a table in the lounge.",
    photo: {
      src: "/site/bar-and-lounge.webp",
      alt: "A cocktail, a beer and a coffee on the bar, with bottles on the shelf behind",
      width: 1200,
      height: 800,
      placeholder: true,
    },
  },
  restaurant: {
    title: "Restaurant",
    text: "Ethiopian dishes and familiar favourites, from breakfast to late dinner.",
    photo: {
      src: "/site/restaurant.webp",
      alt: "Injera on a round tray with several stews, and a cup of coffee",
      width: 1200,
      height: 800,
      placeholder: true,
    },
  },
  rooms: {
    title: "Rooms",
    text: "Stay the night, with the bar, the lounge and the kitchen under the same roof.",
    photo: {
      src: "/site/rooms.webp",
      alt: "A made-up double bed beside a window, with a lamp on the bedside table",
      width: 1200,
      height: 800,
      placeholder: true,
    },
  },
} as const satisfies Record<string, SiteArea>;
