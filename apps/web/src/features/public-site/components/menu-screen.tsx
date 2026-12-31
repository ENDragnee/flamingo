import { Suspense } from "react";
import { guestMenu } from "@/server/public-page";
import { MenuList } from "./menu-list.client";
import { PAGE_WIDTH } from "./page-width";

/**
 * The menu anyone can read (EPIC-08/D22): nothing to order with and no call
 * button, which only a table's own page has (D19).
 */
export function MenuScreen() {
  return (
    <div className={`${PAGE_WIDTH} flex flex-col gap-5 py-12`}>
      <h1 className="text-[clamp(28px,4vw,40px)] font-extrabold">Menu</h1>
      <MenuSection />
    </div>
  );
}

/** The menu's place on a page: its shape until it is read. */
export function MenuSection() {
  return (
    <Suspense
      fallback={
        <div aria-hidden="true" className="h-[60vh] animate-pulse rounded-lg bg-secondary" />
      }
    >
      <GuestMenu />
    </Suspense>
  );
}

/** The menu as it is now, or what a guest can do without it. Call it inside `<Suspense>`. */
export async function GuestMenu() {
  const menu = await guestMenu();
  if (!menu) {
    return (
      <p role="alert" className={NOTE}>
        We can&apos;t show the menu right now. Reload the page to try again, or ask our staff.
      </p>
    );
  }
  if (menu.categories.length === 0) {
    return <p className={NOTE}>Our menu is not here yet. Please ask our staff what we serve.</p>;
  }
  return <MenuList menu={menu} />;
}

const NOTE = "rounded-lg border bg-card p-5";
