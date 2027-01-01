import { cn } from "@waldo/ui/lib/utils";
import { Suspense, type ReactNode } from "react";
import { requireStaff } from "@/server/staff";
import { Brand } from "@/shared/brand";
import { LiveUpdates } from "@/shared/live-updates.client";
import { ThemeToggle } from "@/shared/theme-toggle.client";
import { toneForRole } from "@/shared/staff-navigation";
import { navigationFor } from "../view-models/navigation";
import { firstName, initials, TONE_CLASSES } from "../view-models/tones";
import { ScreenTitle } from "./screen-title.client";
import { SignOutButton } from "./sign-out-button.client";
import { StaffNav } from "./staff-nav.client";

interface StaffShellProps {
  /** The notifications slice's inbox, from the layout: slices don't import each other. */
  inbox: ReactNode;
  children: ReactNode;
}

/**
 * The frame around every staff screen, as in the v4 prototype (DEC-0031): a
 * white sidebar with the role's screens and the signed-in person, and a top
 * bar with the screen's title, the theme toggle and "Sign out". Under it, above
 * the screen, are the person's notifications. Below 860 px the sidebar becomes
 * a tab bar along the bottom.
 *
 * The frame is static; the parts that read the session sit inside
 * `<Suspense>` (EPIC-01/D4, Cache Components), and a signed-out visit is sent
 * to `/sign-in` from there. The screen itself checks again (EPIC-01/D3).
 * On paper only the screen is left.
 */
export function StaffShell({ inbox, children }: StaffShellProps) {
  return (
    <div className="grid min-h-dvh min-[860px]:grid-cols-[244px_minmax(0,1fr)] print:block print:min-h-0">
      <aside className="fixed inset-x-0 bottom-0 z-20 flex flex-row gap-0 border-t bg-card px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom,0px))] shadow-[0_-6px_20px_-12px_var(--shadow-tint)] min-[860px]:sticky min-[860px]:top-0 min-[860px]:h-dvh min-[860px]:flex-col min-[860px]:gap-0.5 min-[860px]:overflow-y-auto min-[860px]:border-t-0 min-[860px]:border-r min-[860px]:px-3 min-[860px]:py-[18px] min-[860px]:shadow-none print:hidden">
        <Brand className="hidden px-2.5 pb-3.5 min-[860px]:flex" />
        <Suspense fallback={<NavFallback />}>
          <SidebarForStaff />
        </Suspense>
      </aside>

      <main className="min-w-0">
        <header className="sticky top-0 z-[5] flex items-center justify-between gap-3 border-b bg-card px-4 py-2.5 min-[860px]:px-7 min-[860px]:py-3.5 print:hidden">
          {/* It reads the path, which a screen such as `/floor/bills/[id]` has only per request. */}
          <Suspense fallback={<div />}>
            <ScreenTitle />
          </Suspense>
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Only the name reads the session; the controls show at once. */}
            <Suspense fallback={null}>
              <StaffBadge />
            </Suspense>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>
        <div className="max-w-[1320px] px-4 pt-4 pb-[110px] min-[860px]:px-7 min-[860px]:pt-[22px] min-[860px]:pb-12 print:max-w-none print:p-0">
          <div className="contents print:hidden">
            <Suspense fallback={null}>
              <LiveForStaff />
            </Suspense>
            {/* On its own, so the screen never waits for it. */}
            <Suspense fallback={null}>{inbox}</Suspense>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

async function SidebarForStaff() {
  const staff = await requireStaff();
  const tone = TONE_CLASSES[toneForRole(staff.role, staff.screens)];
  return (
    <>
      <StaffNav
        groups={navigationFor(staff.role, staff.screens)}
        showHeadings={staff.role === "admin"}
      />
      <div className="hidden min-h-3.5 flex-1 min-[860px]:block" />
      <div className="hidden items-center gap-2.5 border-t px-2.5 py-3 min-[860px]:flex">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-9 flex-none place-items-center rounded-md text-sm font-bold",
            tone.avatar,
          )}
        >
          {initials(staff.name)}
        </span>
        <div className="min-w-0">
          <b className="block truncate">{staff.name}</b>
          <small className="text-muted-foreground">{staff.roleName}</small>
        </div>
      </div>
    </>
  );
}

/** Live updates on the topics the person's role may hear, with the offline notice. */
async function LiveForStaff() {
  const staff = await requireStaff();
  return <LiveUpdates topics={staff.topics} />;
}

async function StaffBadge() {
  const staff = await requireStaff();
  return (
    // Cut short on a phone when a long title leaves it no room.
    <span className="min-w-0 truncate rounded-md bg-secondary px-2 py-0.5 text-sm font-semibold text-muted-foreground">
      {firstName(staff.name)} · {staff.roleName}
    </span>
  );
}

/** Grey bars where the screen links will be, while the session is read. */
function NavFallback() {
  return (
    <div aria-hidden="true" className="flex w-full flex-row gap-1 min-[860px]:flex-col">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-14 flex-1 animate-pulse rounded-md bg-secondary min-[860px]:h-10 min-[860px]:flex-none"
        />
      ))}
    </div>
  );
}
