import {
  type AuthorizationError,
  isAuthenticationError,
  isAuthorizationError,
  type AccessOptions,
} from "@waldo/authz";
import {
  can,
  CHANGE_PASSWORD_PATH,
  permissionsForScreen,
  screensFor,
  topicsFor,
  type PermissionKey,
  type ScreenPermission,
} from "@waldo/capabilities";
import { stationSchema, type RealtimeTopic, type Station } from "@waldo/contracts";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after, connection } from "next/server";
import { firstScreen } from "@/shared/staff-navigation";
import { audit } from "./audit";
import { guard, type StaffPrincipal } from "./auth";

/** The signed-in staff member, as pages draw them. */
export interface CurrentStaff {
  id: string;
  name: string;
  email: string;
  role: string;
  roleName: string;
  mustChangePassword: boolean;
  /** Paths of the screens their role opens, with its modules on. */
  screens: string[];
  /** The live-update topics their role may listen to (`topicsFor`). */
  topics: RealtimeTopic[];
  /** The stations whose items they may mark sold out (EPIC-02/D1). */
  soldOutStations: Station[];
  /** They may open a table's bill, and so see a bill's own screen (EPIC-03/D1). */
  opensBills: boolean;
  /** They may open tabs and move their own to a table (EPIC-03/D1). */
  opensTabs: boolean;
  /** They may see and attend guest calls (EPIC-03/D1). */
  attendsCalls: boolean;
  /** They may book, change and close reservations (EPIC-05/D12). */
  booksReservations: boolean;
  /** They may seat a reservation, and say its guests left (EPIC-05/D12). */
  seatsReservations: boolean;
  /** They may read every section and table, from the table board (EPIC-03/D8). */
  seesTables: boolean;
  /** They may read who the waiters are, to choose one for a table's bill (EPIC-05/D8). */
  listsWaiters: boolean;
  /** They may confirm, link and decline the website's requests (EPIC-08/D8). */
  handlesRequests: boolean;
  /** They may list every open bill and take payment on it (EPIC-04/D1, D7). */
  paysOpenBills: boolean;
  /** They may charge a bill to a guest's room; nobody may while the inn is off (EPIC-06/D22). */
  chargesRooms: boolean;
  /** They may see a guest's folio, take payment on it and correct it (EPIC-06/D22). */
  managesFolios: boolean;
  /** They may set what each serve uses of the stock; nobody may while stock is off (EPIC-09/D22). */
  managesRecipes: boolean;
  /** The stations whose stock they may see; none while stock is off (EPIC-09/D10). */
  stockStations: Station[];
  /** The stations whose waste they may log (EPIC-09/D10). */
  wasteStations: Station[];
  /** They may record deliveries (EPIC-09/D10). */
  receivesStock: boolean;
  /** They may record counts (EPIC-09/D10). */
  countsStock: boolean;
  /** They may add, edit, archive and restore stock items (EPIC-09/D10). */
  managesStock: boolean;
  /** They may close the business day and read closed ones (EPIC-04/D1, D7). */
  closesDay: boolean;
  /** They decide on discounts above the limit (EPIC-04/D5). */
  approvesDiscounts: boolean;
}

/** Whose bills someone may take payment on (EPIC-04/D1). */
export type TakesPayment = "any" | "own" | null;

/**
 * The Data Access Layer for pages (EPIC-01/D3).
 *
 * The signed-in staff member, or `null`. Read once per request, and kept by
 * the browser's router for up to five minutes, so use it only to draw a page.
 * What decides is `requirePermission`, and the API's own check.
 */
export async function getStaff(): Promise<CurrentStaff | null> {
  "use cache: private";
  const principal = await guard.identify(await headers());
  if (!principal) return null;
  const { id, name, email, role, roleName, mustChangePassword } = principal;
  return {
    id,
    name,
    email,
    role,
    roleName,
    mustChangePassword,
    screens: screensFor(principal),
    topics: topicsFor(principal),
    // The list is read from the menu, so marking takes seeing it as well.
    soldOutStations: can(principal, "menu.item.view")
      ? stationSchema.options.filter((scope) =>
          can(principal, "menu.item.mark-sold-out", { scope }),
        )
      : [],
    opensBills: can(principal, "service.bill.open"),
    opensTabs: can(principal, "service.bill.open-tab"),
    attendsCalls: can(principal, "service.call.attend"),
    booksReservations: can(principal, "lounge.reservation.book"),
    seatsReservations: can(principal, "lounge.reservation.seat"),
    // The same three that `GET /floor` asks for.
    seesTables: (
      ["service.bill.open", "service.bill.open-tab", "service.round.approve"] as const
    ).some((permission) => can(principal, permission)),
    // `GET /staff` is the only read that names them, so front desk has none yet.
    listsWaiters: can(principal, "staff.account.manage"),
    handlesRequests: can(principal, "requests.request.handle"),
    paysOpenBills:
      can(principal, "billing.payment.take-any") && can(principal, "settings.day.close"),
    chargesRooms: can(principal, "inn.folio.charge"),
    managesFolios: can(principal, "inn.folio.manage"),
    managesRecipes: can(principal, "stock.recipe.manage"),
    stockStations: stationSchema.options.filter((scope) =>
      can(principal, "stock.item.view", { scope }),
    ),
    wasteStations: stationSchema.options.filter((scope) =>
      can(principal, "stock.waste.record", { scope }),
    ),
    receivesStock: can(principal, "stock.delivery.receive"),
    countsStock: can(principal, "stock.count.record"),
    managesStock: can(principal, "stock.item.manage"),
    closesDay: can(principal, "settings.day.close"),
    approvesDiscounts: can(principal, "billing.adjustment.approve"),
  };
}

/**
 * The signed-in staff member, or a redirect: to `/sign-in` without a session,
 * to `/change-password` while a temporary password is in use. Call it inside
 * `<Suspense>` (Cache Components).
 */
export async function requireStaff(): Promise<CurrentStaff> {
  const staff = await getStaff();
  if (!staff) redirect("/sign-in");
  if (staff.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  return staff;
}

/**
 * The staff member, once they hold `permission`, checked against the database
 * now. Redirects as `requireStaff` does; otherwise a refusal is audited and
 * throws `AuthorizationError`.
 */
export async function requirePermission(
  permission: PermissionKey,
  options?: AccessOptions,
): Promise<StaffPrincipal> {
  // The session check reads the clock, which Cache Components refuses before
  // a request arrives.
  await connection();
  try {
    return await guard.authorize(await headers(), permission, options);
  } catch (error) {
    if (isAuthenticationError(error)) redirect("/sign-in");
    if (isAuthorizationError(error)) {
      after(() => audit.flush());
      if (changesPassword(error)) redirect(CHANGE_PASSWORD_PATH);
    }
    throw error;
  }
}

/** Lets a page show the screen at `path`, or sends the caller to their own first screen. */
export async function requireScreen(path: string): Promise<void> {
  const [first, ...others] = permissionsForScreen(path);
  if (!first) throw new Error(`No permission opens the screen ${path}`);
  const { permission, scope } = others.length ? await heldOf([first, ...others]) : first;
  await orOwnScreen(requirePermission(permission, scope === undefined ? {} : { scope }), path);
}

/**
 * The one of `ways` the caller holds, so that the kitchen's visit to `/stock`
 * is not recorded as a refusal of the bar's (EPIC-09/D10); the first when they
 * hold none, for `requirePermission` to refuse once.
 */
async function heldOf(
  ways: readonly [ScreenPermission, ...ScreenPermission[]],
): Promise<ScreenPermission> {
  await connection();
  const principal = await guard.identify(await headers());
  const held =
    principal &&
    ways.find(({ permission, scope }) =>
      can(principal, permission, scope === undefined ? {} : { scope }),
    );
  return held ?? ways[0];
}

/**
 * Lets a page show a bill to whoever opens bills on the floor or tabs at the
 * bar (EPIC-03/D1, D10), or sends the caller to their own first screen. No
 * screen's own permission fits: `/floor`'s would refuse bartenders. The API
 * decides who may change the bill.
 */
export async function requireBillScreen(): Promise<{
  id: string;
  screens: string[];
  takesPayment: TakesPayment;
  /** They decide on discounts above the limit (EPIC-04/D5). */
  approvesDiscounts: boolean;
  /** They may charge a bill to a guest's room; nobody may while the inn is off (EPIC-06/D22). */
  chargesRooms: boolean;
  /** They may void an open bill (EPIC-04/D6). */
  voidsBills: boolean;
}> {
  await connection();
  const principal = await guard.identify(await headers());
  // The one they hold, so a bartender's visit is not recorded as a refusal.
  const permission =
    principal && can(principal, "service.bill.open-tab")
      ? "service.bill.open-tab"
      : "service.bill.open";
  const staff = await orOwnScreen(requirePermission(permission));
  const takesPayment = can(staff, "billing.payment.take-any")
    ? "any"
    : can(staff, "billing.payment.take")
      ? "own"
      : null;
  return {
    id: staff.id,
    screens: screensFor(staff),
    takesPayment,
    approvesDiscounts: can(staff, "billing.adjustment.approve"),
    chargesRooms: can(staff, "inn.folio.charge"),
    voidsBills: can(staff, "billing.bill.void"),
  };
}

/** What `check` gives, or a redirect to the caller's own first screen when it refuses them. */
async function orOwnScreen<T>(check: Promise<T>, refusedPath?: string): Promise<T> {
  try {
    return await check;
  } catch (error) {
    if (!isAuthorizationError(error)) throw error;
    const { screens } = await requireStaff();
    // Never back to the screen just refused, even if `getStaff` is out of date.
    redirect(firstScreen(screens.filter((screen) => screen !== refusedPath)));
  }
}

function changesPassword({ decision }: AuthorizationError): boolean {
  return decision.refusal?.details?.redirectTo === CHANGE_PASSWORD_PATH;
}
