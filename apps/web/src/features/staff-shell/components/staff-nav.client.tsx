"use client";

import { cn } from "@waldo/ui/lib/utils";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useFlagsOff } from "@/shared/feature-flags.client";
import { flagForScreen, screenForPath, type StaffScreen } from "@/shared/staff-navigation";
import { splitTabBar } from "../view-models/tab-bar";
import { TONE_CLASSES } from "../view-models/tones";
import { ScreenIcon } from "./screen-icon";

interface StaffNavProps {
  groups: { group: string; screens: StaffScreen[] }[];
  /** Admin sees every area, so its sidebar is headed by area; other roles see one list. */
  showHeadings: boolean;
}

/**
 * The role's screen links, as in the v3 prototype: a list down the side from
 * 860 px, a tab bar along the bottom on a phone. The tab bar holds at most
 * four screens; the rest open from "More", so the bar never scrolls. The
 * entry for the current screen (or the screen above it) is drawn in its colour.
 *
 * The server lists the role's screens; a screen whose flag the browser has
 * since loaded as off is left out at once, without waiting for the server's
 * list to be read again (DEC-0026).
 */
export function StaffNav({ groups: listed, showHeadings }: StaffNavProps) {
  const current = screenForPath(usePathname())?.path;
  const off = useFlagsOff();
  const groups = listed
    .map(({ group, screens }) => ({
      group,
      screens: screens.filter((screen) => !off.has(flagForScreen(screen.path) ?? "")),
    }))
    .filter(({ screens }) => screens.length > 0);

  return (
    <>
      <nav aria-label="Screens" className="hidden w-full flex-col gap-0.5 min-[860px]:flex">
        {groups.map(({ group, screens }) => (
          <div key={group} className="contents">
            {showHeadings && (
              <div className="px-3 pt-3.5 pb-1 text-[12.5px] font-bold text-muted-foreground">
                {group}
              </div>
            )}
            {screens.map((screen) => {
              const active = screen.path === current;
              return (
                <Link
                  key={screen.path}
                  href={screen.path}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-2.5 rounded-md px-3 font-semibold text-muted-foreground",
                    active
                      ? TONE_CLASSES[screen.tone].active
                      : "hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <ScreenIcon name={screen.icon} />
                  <span>{screen.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <TabBar screens={groups.flatMap((g) => g.screens)} current={current} />
    </>
  );
}

const TAB_CLASSES =
  "flex min-h-14 flex-1 basis-0 flex-col items-center justify-center gap-[3px] rounded-md px-1 py-1.5 text-center text-[11.5px] leading-[1.15] font-semibold text-muted-foreground";

/** The phone tab bar: up to four tabs, then "More" with the rest in a menu above the bar. */
function TabBar({ screens, current }: { screens: StaffScreen[]; current: string | undefined }) {
  const { tabs, more } = splitTabBar(screens);
  // The menu belongs to the screen it was opened on: any navigation, the
  // browser's back and forward included, closes it.
  const [openOn, setOpenOn] = useState<string | undefined | null>(null);
  // Forget it as soon as the screen changes, so coming back does not reopen it.
  if (openOn !== null && openOn !== current) setOpenOn(null);
  const open = openOn !== null && openOn === current;
  const setOpen = (value: boolean) => setOpenOn(value ? current : null);
  const menuId = useId();
  const activeInMore = more.find((screen) => screen.path === current);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenOn(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <nav aria-label="Screens" className="flex w-full flex-row min-[860px]:hidden">
      {tabs.map((screen) => {
        const active = screen.path === current;
        return (
          <Link
            key={screen.path}
            href={screen.path}
            aria-current={active ? "page" : undefined}
            onClick={() => setOpen(false)}
            className={cn(TAB_CLASSES, active && TONE_CLASSES[screen.tone].active)}
          >
            <ScreenIcon name={screen.icon} />
            <span>{screen.label}</span>
          </Link>
        );
      })}

      {more.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen(!open)}
            className={cn(
              TAB_CLASSES,
              activeInMore ? TONE_CLASSES[activeInMore.tone].active : open && "text-foreground",
            )}
          >
            <ScreenIcon name="more" />
            <span>More</span>
          </button>

          {open && (
            <>
              {/* Tapping anywhere outside the menu closes it. */}
              <button
                type="button"
                aria-label="Close menu"
                tabIndex={-1}
                onClick={() => setOpen(false)}
                className="fixed inset-0 -z-10 cursor-default bg-foreground/10 dark:bg-black/45"
              />
              <ul
                id={menuId}
                className="absolute right-2 bottom-full mb-2 flex max-h-[60dvh] w-60 flex-col gap-0.5 overflow-y-auto rounded-lg border bg-card p-1.5 shadow-[0_12px_32px_-12px_var(--shadow-tint)]"
              >
                {more.map((screen) => {
                  const active = screen.path === current;
                  return (
                    <li key={screen.path}>
                      <Link
                        href={screen.path}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={cn(
                          "flex min-h-11 items-center gap-2.5 rounded-md px-3 font-semibold text-muted-foreground",
                          active
                            ? TONE_CLASSES[screen.tone].active
                            : "hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        <ScreenIcon name={screen.icon} />
                        <span>{screen.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </nav>
  );
}
