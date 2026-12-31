import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { publicSite } from "@/server/public-page";
import { Brand } from "@/shared/brand";
import { bookingLinks } from "../view-models/site";
import { ButtonLink } from "./button-link.client";
import { DeviceTheme } from "./device-theme.client";
import { PAGE_WIDTH } from "./page-width";
import { SiteFooter } from "./site-footer";

const NAV_LINK =
  "inline-flex min-h-11 items-center rounded-md px-2.5 font-semibold whitespace-nowrap hover:bg-muted";

/**
 * The guests' frame (EPIC-08/D22): the brand, the links and "Staff sign-in"
 * above, the address, hours and phone below. It reads no session, so signed-in
 * staff see the same pages as a guest (D20).
 */
export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <DeviceTheme />
      <header className="border-b bg-card">
        <div
          className={`${PAGE_WIDTH} flex flex-wrap items-center justify-between gap-x-6 py-2.5 md:flex-nowrap`}
        >
          <Link href="/" className="inline-flex min-h-11 items-center">
            <Brand />
          </Link>
          <nav
            aria-label="Site"
            className="order-last -mx-2.5 flex w-[calc(100%+20px)] items-center md:order-none md:mx-0 md:w-auto md:flex-1"
          >
            <Link href="/menu" className={NAV_LINK}>
              Menu
            </Link>
            <Suspense fallback={null}>
              <BookingNav />
            </Suspense>
          </nav>
          <ButtonLink href="/sign-in" variant="outline">
            Staff sign-in
          </ButtonLink>
        </div>
      </header>
      {/* A column, so a page can fill it down to the footer (`TableScreen`). */}
      <main className="flex flex-1 flex-col">{children}</main>
      <Suspense fallback={null}>
        <SiteFooter />
      </Suspense>
    </div>
  );
}

/** "Book a room" and "Book a table", each only while it is offered (D7). */
export async function BookingNav() {
  const { flags } = await publicSite();
  return bookingLinks(flags).map(({ href, label }) => (
    <Link key={href} href={href} className={NAV_LINK}>
      {label}
    </Link>
  ));
}
