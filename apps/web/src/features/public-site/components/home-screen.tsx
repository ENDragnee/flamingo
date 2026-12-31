import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import { SITE_AREAS, SITE_HEADLINE, type SiteArea } from "@/content/site";
import { publicRooms, publicSite } from "@/server/public-page";
import {
  BOOKING_ID,
  bookingAction,
  bookingLinks,
  guestsUpTo,
  rateFrom,
  telHref,
} from "../view-models/site";
import { ButtonLink } from "./button-link.client";
import { PAGE_WIDTH } from "./page-width";

/**
 * The home page (EPIC-08/D22), after v4's guest page. Its words and photos are
 * in `content/site.ts`; the headline, the links and the rates are read for each
 * visit, so they wait in `<Suspense>` and the build never needs them (D18).
 * Where Flamingo is, when it is open and its phone are in the footer below.
 */
export function HomeScreen() {
  return (
    <>
      {/* The one dark band, in both themes. */}
      <section className="bg-(--art-rail) py-[clamp(40px,8vw,88px)] text-card dark:text-foreground">
        <div className={PAGE_WIDTH}>
          <Suspense
            fallback={
              <div aria-hidden="true" className="h-[3.3em] text-[clamp(32px,5.5vw,56px)]" />
            }
          >
            <Headline />
          </Suspense>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <ButtonLink href="/menu">See the menu</ButtonLink>
            <Suspense fallback={null}>
              <BookingButton />
            </Suspense>
          </div>
        </div>
      </section>

      <div className={`${PAGE_WIDTH} flex flex-col gap-14 py-12`}>
        <div className="grid gap-x-8 gap-y-14 md:grid-cols-2">
          <Area area={SITE_AREAS.barAndLounge} />
          <Area area={SITE_AREAS.restaurant} />
        </div>
        <Area area={SITE_AREAS.rooms} wide>
          <Suspense fallback={<div aria-hidden="true" className="h-40" />}>
            <RoomRates />
          </Suspense>
        </Area>
        <Suspense fallback={null}>
          <Booking />
        </Suspense>
      </div>
    </>
  );
}

/** Admin's headline, or the site's own words until there is one. */
export async function Headline() {
  const { facts } = await publicSite();
  return (
    <h1 className="max-w-[18ch] text-[clamp(32px,5.5vw,56px)] font-extrabold wrap-anywhere">
      {facts.headline ?? SITE_HEADLINE}
    </h1>
  );
}

export async function BookingButton() {
  const { facts, flags } = await publicSite();
  const action = bookingAction(bookingLinks(flags), facts.phone);
  return (
    action && (
      <ButtonLink href={action.href} variant="outline" className="text-foreground">
        {action.label}
      </ButtonLink>
    )
  );
}

/** One area with its photo: above the words, or beside them when `wide`. */
function Area({
  area: { title, text, photo },
  wide = false,
  children,
}: {
  area: SiteArea;
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={wide ? "grid items-center gap-x-8 gap-y-4 md:grid-cols-2" : "flex flex-col gap-4"}
    >
      <Image
        src={photo.src}
        alt={photo.alt}
        width={photo.width}
        height={photo.height}
        sizes="(min-width: 1080px) 508px, (min-width: 768px) 50vw, 100vw"
        className="aspect-3/2 w-full rounded-lg object-cover"
      />
      <div className="min-w-0">
        <h2 className="text-2xl font-bold">{title}</h2>
        <p className="mt-2 max-w-[56ch] text-muted-foreground">{text}</p>
        {children}
      </div>
    </section>
  );
}

/** Each room type with its rate as the inn has it now, never a copy (D17). */
export async function RoomRates() {
  const types = await publicRooms();
  if (types.length === 0) return null;
  return (
    <ul aria-label="Room types" className="mt-4 divide-y border-y">
      {types.map(({ id, name, maxGuests, nightlyRate }) => (
        <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3">
          <span className="min-w-0 wrap-anywhere">
            <b>{name}</b>{" "}
            <span className="text-sm text-muted-foreground">{guestsUpTo(maxGuests)}</span>
          </span>{" "}
          <span>{rateFrom(nightlyRate)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The request links; with none offered, the phone; with no phone either, nothing (D7, D17). */
export async function Booking() {
  const { facts, flags } = await publicSite();
  const links = bookingLinks(flags);
  const tel = facts.phone && telHref(facts.phone);
  if (links.length === 0 && !tel) return null;
  return (
    <section
      id={BOOKING_ID}
      aria-labelledby={`${BOOKING_ID}-title`}
      className="scroll-mt-4 rounded-lg border bg-card p-[clamp(20px,4vw,32px)]"
    >
      <h2 id={`${BOOKING_ID}-title`} className="text-2xl font-bold">
        {links.length === 1 ? links[0]!.label : "Book a room or table"}
      </h2>
      <p className="mt-2 max-w-[56ch] text-muted-foreground">
        {links.length > 0
          ? "The front desk calls you to confirm. Nothing is booked until then."
          : `Online requests are closed. Please call Flamingo on ${facts.phone}.`}
      </p>
      <div className="mt-4 flex flex-wrap gap-2.5">
        {links.map(({ href, label }) => (
          <ButtonLink key={href} href={href}>
            {label}
          </ButtonLink>
        ))}
        {links.length === 0 && tel && <ButtonLink href={tel}>Call us</ButtonLink>}
      </div>
    </section>
  );
}
