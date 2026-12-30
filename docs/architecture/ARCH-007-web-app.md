---
id: ARCH-007
title: The web app
status: draft
updated: 2026-12-30
---

# ARCH-007 · The web app

How `apps/web` is organised: routes, features and shared code. Screens follow the v4 prototype (DEC-0031) through `@waldo/ui`.

```text
apps/web/src/
├── app/
│   ├── (public)/            /, /menu, /t/[qrCode], /request/room, /request/lounge
│   ├── (auth)/              /sign-in, /change-password
│   ├── (staff)/             layout: role nav from capabilities, inside <Suspense>
│   │   ├── floor/           waiter: table board, bill, tabs, calls
│   │   ├── station/[station]/ bar and kitchen tickets
│   │   ├── cashier/         approval queue, payments, day close
│   │   ├── reservations/    lounge reservations: today, coming up, past
│   │   ├── rooms/  bookings/  housekeeping/
│   │   └── admin/           today, approvals, menu, stock, staff, flags, reports, audit
│   └── api/[[...route]]/route.ts   createApiHandler() from @waldo/api
├── features/<feature>/      components, hooks, view models (isolated slices)
├── shared/                  staff providers (api-client, query client, flags), live updates, layout bits
└── proxy.ts                 cookie-presence redirect only (D3)
```

Screen widths follow `openspec/config.yaml`: waiter screens are checked at 375 px, station screens at 768 px.

## 1. Conventions

- **Routes stay thin.** A `page.tsx` sets its metadata and renders one screen from `features/<feature>/`, imported through the slice's `index.ts`.
- **A feature slice has three folders, plus its public `index.ts`:**

  ```text
  features/<feature>/
  ├── index.ts        what routes may import (the screen); everything else is internal
  ├── components/     screens and parts of them; tests beside them (*.test.tsx)
  ├── hooks/          state and calls to the API, used by the components
  └── view-models/    plain functions and types the screen decides with; no React
  ```

  A folder with nothing in it yet is left out. A component that more than one feature needs goes to `@waldo/ui` (generic, such as `PasswordInput`) or `shared/` (Flamingo's own, such as `Brand`).

- **Client components end in `.client.tsx`** and start with `"use client"`. dependency-cruiser keeps them away from server-only code (ARCH-002 §2). A server component cannot call a plain function exported from a client module (such as `buttonVariants`), because the export becomes a client reference.
- **View models are unit tested without rendering** (`features/sign-in/view-models/sign-in.test.ts`); components are tested through what the user sees.
- **Tests:** `pnpm --filter @waldo/web test` runs Vitest with jsdom and the shared MSW server from `@waldo/testing`; requests are answered by MSW handlers, not by mocking the client. Playwright specs live in `tests/e2e/` (ARCH-008).

## 2. Sign-in

- `/sign-in` (`app/(auth)/sign-in/page.tsx`) renders `SignInScreen` (`features/sign-in/components/`): the prototype's brand panel beside the form from 860 px, the form alone on a phone.
- `hooks/use-sign-in.ts` holds both fields, so a failed attempt keeps what was typed and one wrong letter can be fixed in place; the password field has a show/hide button (`PasswordInput`).
- The hook signs in through Better Auth's browser client (`shared/auth-client.ts`, `createAccountClient()` from `@waldo/auth/client`), which posts to `/api/auth/sign-in/email` on the same origin; the response sets the session cookie.
- Every failure the server can name as bad credentials shows "Email or password is incorrect" (the staff-access spec; ARCH-006 §2 makes a deactivated account answer the same). A rate limit and a lost connection have their own messages.
- On success the browser moves to `landingPath(user)` (`view-models/sign-in.ts`): `/change-password` while `mustChangePassword` is set, otherwise `/start` (`app/(auth)/start/page.tsx`), where the server redirects to the first screen the role opens, or `/` when it opens none. This is only navigation; each screen checks the session and permission on the server (EPIC-01/D3).

## 3. The staff frame

- `app/(staff)/layout.tsx` wraps every staff screen in `StaffShell` (`features/staff-shell/`), laid out as the v4 prototype: a white sidebar with the role's screens and the signed-in person, a top bar with the screen's title, the theme toggle (§4) and "Sign out", and the person's notifications above the screen (§14). Below 860 px the sidebar is a tab bar along the bottom, holding at most four screens; the rest open from a "More" menu above the bar (`view-models/tab-bar.ts`), so the bar never scrolls. "More" takes the screen's colour while one of its screens is open.
- The frame is static. The parts that read the session sit inside `<Suspense>` (EPIC-01/D4), and so does the title, which reads the path: a screen with a segment known only per request (`/floor/bills/[id]`) could not be prerendered otherwise. A signed-out visit goes to `/sign-in`, and a temporary password goes to `/change-password`.
- **Changing the password:** `/change-password` (`app/(auth)/change-password/page.tsx`) renders `ChangePasswordScreen` (`features/change-password/`), laid out as the sign-in form column, outside the staff frame. The form takes the current password, the new one and the new one again; `view-models/change-password.ts` checks length, the confirmation and reuse before sending, and names each refusal the server returns (`PASSWORD_UNCHANGED` from `@waldo/auth`, `INVALID_PASSWORD`). The hook calls Better Auth's `changePassword` with `revokeOtherSessions`, so other devices are signed out; the server then clears `mustChangePassword` (`onPasswordChanged`), and the browser goes to `/start` and refreshes, so the router drops its copy of the session. While a temporary password is in use, `requireStaff` and `requirePermission` send every other screen here (the `password-change-required` rule, ARCH-005).
- **Navigation:** the permissions in `@waldo/capabilities` name the screens they open, and `getStaff()` lists the ones the signed-in person has. `shared/staff-navigation.ts` holds how each is drawn (label, description, sidebar group, colour, icon) and their order. A test fails when the two lists differ. `navigationFor()` (`features/staff-shell/view-models/navigation.ts`) puts them together for a role. Admin's sidebar has v4's areas as headings and leaves out the screens other roles work on (DEC-0031), except those Oversight names (Reservations, §15, and the inn's room status, §19, room board and bookings, §20); admin can still open the rest by address, because the role holds every permission. An `/admin` screen that no area names goes under the last one.
- **Session read:** `server/staff.ts` is the Data Access Layer (ARCH-005 §4). Besides the screens and topics, it says what the person may do on a screen several roles share (`soldOutStations`, `opensTabs`, `attendsCalls`, `paysOpenBills`). `getStaff()` uses `use cache: private`, so the browser may keep its answer for up to five minutes: draw with it, never decide with it.
- **Proxy:** `src/proxy.ts` sends a visit without a session cookie to `/sign-in`. Its `matcher` lists the staff paths; a new top-level staff path is added there, and a test checks it.
- **Providers:** `app/(staff)/layout.tsx` wraps the frame in `StaffProviders` (`shared/staff-providers.client.tsx`): the generated `@waldo/api-client`, configured for `/api/v1` on the page's origin, a TanStack Query client, and the feature flags (§5). Screens outside the frame (sign-in, change password) have none of them.
- **Screens not yet built** render `PlaceholderScreen`, which names the task that builds them. `ScreenGuard` checks the screen's permission on the server (`requireScreen`) and sends anyone without it to their own first screen; the refusal is audited.
- **Optional later screens** (DEC-0031): `OPTIONAL_SCREENS` in `shared/staff-navigation.ts` lists the v4 screens no epic plans. No permission opens them, so `OptionalScreen` draws the same message and checks only that the role has the screen in its navigation; a refusal is not audited, as there is nothing to protect. On a phone they come after the built and planned screens. When an epic takes one on, it gets a permission and moves to `STAFF_SCREENS`.

## 4. Light and dark

- Two themes (DEC-0030): the tokens in `@waldo/ui` change with `data-theme="light|dark"` on `<html>`, and Tailwind's `dark:` variant follows the same attribute. Screens use tokens, never fixed colours.
- `shared/theme.ts` holds the logic: a choice saved in `localStorage` (`flamingo-theme`) wins, otherwise the device's `prefers-color-scheme`. Where storage is blocked, a choice still holds until the page is reloaded.
- `ThemeScript` (`shared/theme-script.client.tsx`) sits in the root layout's `<head>`. Its inline script sets the attribute while the page is parsed, so a dark page never flashes light (Next's "preventing flash before hydration" guide); `<html>` carries `suppressHydrationWarning` for it. After hydration it applies the theme again, because React's development remount clears it, and it follows a change to the device setting while no choice is saved.
- `ThemeToggle` (`shared/theme-toggle.client.tsx`) is in the staff top bar and on the sign-in screen. In the top bar it sits outside the `<Suspense>` that reads the session, so it shows at once. Its icon is chosen with `dark:`, so it is right on first paint.

## 5. Feature flags

- `shared/feature-flags.client.tsx` mounts `EffectiveFlagsWebProvider` from `@waldo/feature-flags/web` through `@openfeature/react-sdk`, in the `flamingo-staff` domain (DEC-0026, ARCH-006 §9). It answers from `GET /api/v1/feature-flags/effective` for the signed-in person and never suspends: until the flags arrive each flag answers the default its caller gives. Mounting the staff frame again reloads them, and `reloadFeatureFlags()` reloads them on demand.
- **Hidden screens:** a screen's flag is its module's (`flagForScreen` in `shared/staff-navigation.ts`, from the permission that opens it: `inn.room.view` → `inn`). The server already leaves a switched-off module's screens out of `getStaff()`; `StaffNav` also leaves out any whose flag the browser has since loaded as off (`useFlagsOff`), so the navigation follows a change without waiting for the cached session. The screen itself is refused on the server either way (ARCH-005).
- **Admin screen:** `/admin/flags` (`features/feature-flags/`, opened by `settings.feature-flag.manage`) lists every declared flag from `GET /api/v1/feature-flags`, each headed by the name of the module it switches (`stock` → "Stock", `flagLabel` in `view-models/feature-flags.ts`) with a note that switching it off hides the module's screens and refuses its permissions, admin included; the required modules follow, listed as always on. Each flag has its own editor: whether the targets and window apply, the default, an optional window (entered in the browser's time), and role and person targets. Role targets are picked from `GET /api/v1/roles`, custom roles included (the system roles without `staff.role.manage`); people come from the staff list. "Save" sends `PUT /api/v1/feature-flags/{key}` with the version it loaded; a conflict says someone else changed the flag. After a save the list is read again, this browser's flags are reloaded and the server's part of the page refreshed.

## 6. Staff admin

- `/admin/staff` (`features/staff-admin/`, opened by `staff.account.manage`) is laid out as the v3 prototype's staff view: "Add staff" above the list, and at desktop width the chosen account's forms beside it. `StaffAdminScreen` is a server component that names the signed-in account (`getStaff()`), so the list marks it "(you)"; what may be done to it is still the server's to refuse.
- The list (`GET /api/v1/staff`) shows name, email, role and status, active accounts first, and marks a temporary password in use. No password data reaches the browser.
- **Add staff** takes a name, an email, one role and a temporary password (typed, or "Suggest" for three groups of four readable characters); the person changes it at first sign-in (§3).
- **Manage** opens one account's panel, with a form per write: name and role ("Save changes", sent with the version loaded, DEC-0020), a temporary password ("Reset password": the person is signed out on every device), and deactivate (after a confirmation) or reactivate.
- **Refusals:** `view-models/staff-admin.ts` (`refusalOf`) shows a rule's words as the server sent them (`own-account`, `last-active-admin`), puts field errors beside their field (a taken email, a missing role, a short password), and names a lost race ("Someone else changed this account…"), a lost connection and an ended session. Each form keeps its own refusal.
- **Roles:** the picker lists `GET /api/v1/roles`. That route takes `staff.role.manage`; without it the picker offers the system roles and any role a listed account holds.
- After every write the staff list and the role list (its staff counts) are read again.

## 7. Live updates

- `shared/live-refresh.client.ts` holds `useLiveRefresh(topics)` (FEATURE-0106, 6.3). It asks `GET /api/realtime/token` once per page to learn the transport (`transport: "sse"` for the SSE stream; otherwise Ably, whose client is loaded only then) and keeps one subscriber per page. A signal on any of `topics` refetches every TanStack query and calls `router.refresh()`, gathered for 100 ms from the first one, so both client lists and the server's part of the page (navigation included) follow, through the normal permission-checked path. Refreshes run one at a time, because a new refetch cancels the one under way: signals that arrive during one cause one more after it, and one that takes over 2 s is started again. It returns the connection state.
- The staff frame mounts `LiveUpdates` (`shared/live-updates.client.tsx`) inside `<Suspense>`, on the topics the person's role may hear (`CurrentStaff.topics`, from `topicsFor`). It shows "You're offline…" while the connection is lost (6.4). When it is back, the hook refetches once. On the first connection it refetches the queries only, since a signal sent between their first read and then never reached the page; TanStack's own refetch on reconnect is off in `StaffProviders`, so it happens once. A first token that fails is asked for again after 3 s, or at once when the browser comes back online.
- A signal that carries its record (a person's own `user:{id}` topic, DEC-0039) is applied by `applyLivePayload` (`shared/live-payloads.ts`) instead of a refetch: it upserts notifications by id and remembers dismissed ones, so a late or repeated copy cannot bring one back. Plain signals still refetch, and so do `call.changed`, whose record is not used, and each connection. An answer can be older than the signals that came while it was read, so the inbox's read goes through `inboxAfterRead`: what arrived meanwhile is added and what was dismissed left out.
- The topics the frame listens on only filter what arrives: the server's token decides what may be heard (ARCH-006 §3).
- **Every board is live through this one listener** (EPIC-03, 8.3): no screen has a listener or a refetch timer of its own. What a role does not hear shows at the next read (§12). The periodic safety refetch of DEC-0019 is not built (Q-16).
- Playwright: `tests/e2e/live-updates.spec.ts`, and in `tests/e2e/cashier.spec.ts` an approval on the bar's board and a ready ticket on the waiter's phone, each within 3 seconds of the tap.

## 8. Roles

- `/admin/roles` (`features/roles/`, opened by `staff.role.manage`) lists every role from `GET /api/v1/roles`: name and key, system or custom, how many staff hold it, how many permissions it has ("Every permission" for admin), and "Stale permissions" when it holds a grant the code no longer declares.
- `/admin/roles/new` and `/admin/roles/edit?key=…` hold the editor. The key is a query, not a `[key]` segment, so the path is static and the staff frame's title (`usePathname`) prerenders under Cache Components. The editor offers every permission grouped by module (`moduleGroups()`, the catalog's order), each module marked "Always on" or "Switchable module"; a permission with scopes gets a scope picker ("Every scope", or only some). `staff.own-password.change` is left out: everyone holds it by rule. Stale grants are listed apart and are dropped on save. Saving sends the version loaded (DEC-0020); a new role's key comes from its name and never changes, and the browser moves to its page.
- **Refusals:** the admin role is shown read-only (the `admin-role` rule) and system roles offer no delete (`system-role`); deleting a role someone holds shows the `role-in-use` refusal as the server words it. A lost race and field errors are shown as on the staff screen (`shared/api-refusal.ts`).
- **Open screens follow:** every role write signals `staff` and the `user:{id}` topic of each account holding the role, and every staff write signals the changed account's own topic (ARCH-006 §3). The staff frame listens on the person's topics (§7), so a holder's navigation drops a screen whose permission was removed as soon as the role is saved, and the screen itself is refused on their next request.
- Playwright (`tests/e2e/roles.spec.ts`, desktop): create with a scope, edit, the refusals, and a permission removed in one browser hiding its screen in the holder's.

## 9. Menu and tables

- `/admin/menu` (`features/menu/`, opened by `menu.item.manage`) lists every item under its category in menu order, with search and category chips (EPIC-02/D11). "Add item" and each row's "Edit" open a panel beside the list (above it when narrow). Editing has a form per write, as the staff screen (§6): serves and prices, details, then sold out, hide and delete (EPIC-02/D4). "Categories" opens the category tools in the same place: add, rename, place inside a top-level category, and reorder by dragging a row among its siblings or with its arrows (EPIC-02/D3).
- **Saving serves:** the form shows an item's live serves as one list, and the API changes one serve per call. `saveServes` (`view-models/save-serves.ts`) sends only what differs, adds before it retires when every serve is replaced, and reorders last. The calls are not one transaction: when one is refused after others were saved, the form says so and starts again from what was saved. A retired serve's name stays taken on its item, so the form asks for another.
- `/admin/tables` (`features/tables/`, opened by `venue.table.manage`) lists every table under its section with its seats and waiter, and "In use" while it can't be removed (`removable`, EPIC-02/D7); Remove is then disabled, with the reason. "Sections" adds, renames, reorders and removes sections (EPIC-02/D8). A waiter is chosen in the table's row and saved at once; "Share evenly" opens a panel that shows who has which tables, and shares only when confirmed, because it replaces every choice (EPIC-02/D9).
- The waiters come from `GET /api/v1/staff`, which takes `staff.account.manage`; without it the floor still shows and says the waiters can't be changed. Assigning takes `venue.table.assign`; without it the server's refusal is shown.
- **The menu staff order from:** `OrderableMenu` reads `GET /api/v1/menu` (EPIC-02/D5) and lists tiles by category, with search and category chips. An item with one serve is added in one tap; one with several opens its serves to choose from. A sold-out item stays listed: it can be taken out of the round but not added. The screen that shows it holds the round and passes `quantities`, `onAdd` and `onRemove`.
- **The sold-out list:** `SoldOutSection` is on the station screens, under the tickets (§11), and on `/cashier`, under the approvals (§10). It lists the items of the stations the person may mark (`CurrentStaff.soldOutStations`, from `menu.item.mark-sold-out`'s scopes), on a station's screen only that station's, each with one button. A marked item keeps its place. The server checks the scope again. Playwright: `tests/e2e/sold-out.spec.ts`, at tablet width.
- **Edits and live updates:** a form follows the saved record until something is typed. From then on it keeps what was typed and the version it started from, so a change made meanwhile (§7) is refused as a lost race, not overwritten (DEC-0020).
- `shared/panel-form.client.tsx` holds what these screens' panels and forms share. Component tests run against `testing/menu-api.ts` and `testing/venue-api.ts` in each feature, MSW handlers that keep their own state.
- Playwright (`tests/e2e/menu-admin.spec.ts`, `tables-admin.spec.ts`, desktop) covers both against the real API.

## 10. The cashier's screen

- `/cashier` (opened by `service.round.approve`, 768 px) shows the business day, then the rounds waiting for approval, then the open bills to take payment on (§16), then the sold-out list (§9).
- **Business day** (`features/business-day/`, EPIC-03/D2): while no day is open, a form takes the cash counted into the drawer, 0 included, and opens the day (`settings.day.open`). Once it is open, the form's place shows its date, who opened it, when, and the float. When another cashier was first, the form gives way to their day, with a message that the float just typed was not saved.
- **Closing the day** (`CloseDay`, FEATURE-0406, EPIC-04/D7, DEC-0008, DEC-0009) is a `Sheet` from the open day, for whoever holds `settings.day.close` (`CurrentStaff.closesDay`). It reads `GET /api/v1/day/close` each time it opens and follows the signals (§7). While bills or tabs are open it lists them with owner and total, and takes no count. Otherwise it shows the totals by method, the float and the expected cash, all the API's, and takes the counted cash. "Short", "over" or "right" is the count less the expected cash, worked out as it is typed; a difference needs a note before anything is sent. The sheet says first that closing can't be undone.
- **When the API refuses the close,** its words are shown with the new state: the bills now open (the count typed stays), the new expected cash, or that the day is closed already, with a link to its record. The close goes through `useQueueAction` (§11), held above the sheet, so one that got no answer keeps its `Idempotency-Key`; the key also belongs to the day.
- **A closed day** (`/cashier/days/[id]`, `GET /api/v1/days/{id}`, `settings.day.close`) is read-only: totals by method, expected and counted cash, the difference as the API keeps it, the note and who closed it. Closing leads there. No route lists closed days, so nothing on the screens leads to an older one yet.
- **Approvals** (`features/approvals/`, EPIC-03/D5, D10): a card per pending round from `GET /api/v1/approvals`, in the server's order (oldest first), with its bill, owner, wait, lines, subtotal and stations. Approve is one tap. Reject opens four reasons on the card, with a note for "Other", which is asked for before anything is sent. The result, or that another cashier was first, is said above the queue, because the round's card is gone by then; a refusal that leaves the round waiting is said on its card. A decision that got no answer is sent again under the same `Idempotency-Key` (EPIC-03/D9).
- Playwright: `tests/e2e/cashier.spec.ts`, at tablet width. The venue has one open day at a time, so the tests that need one are in this file, run one after the other, and each closes the day it opened.

## 11. The station screens

- `/station/bar` and `/station/kitchen` (768 px, `features/stations/`, EPIC-03/D6, D8) show the station's tickets from `GET /api/v1/stations/{station}/tickets`, each list in the server's order, then its sold-out list (§9). The bar has the open tabs between the two (§12). The stages are sections one under the other, as in v4, not the `Kanban` D8 first named: three columns are too narrow at 768 px.
- **To prepare:** a card per queued ticket with its number, table or tab, owner, time since approval and items. "Ready" moves it to "Ready for pickup". There is no "Start preparing" step as in v4 (Q-09).
- **Ready for pickup:** a card per ready ticket, saying whose it is to pick up and how long it has been ready.
- **Served in the last two hours:** a line per ticket, newest first; left out while there is none.
- **Serve:** on a queued or ready bar ticket for a tab the signed-in person owns, one tap serves it. `StationTickets` reads who is signed in on the server (`getStaff`) and gives it to the client screen; the API decides.
- **Late:** a ticket to prepare that has waited longer than the queue's `lateTicketMinutes` gets a "Late" badge and the trouble colours. It is worked out on the screen against `useNow` (`shared/use-now.client.ts`), which reads the clock every 30 seconds and when a screen Next has kept is shown again, so a ticket turns late without a refetch. `/cashier` uses the same clock for how long a round has waited.
- **Acting on a live queue:** approvals (§10) and tickets share `useQueueAction` (`shared/queue-action.client.ts`). It sends an action that got no answer again under the same `Idempotency-Key`, and any action after an answer under a new one; it keeps the card pending until the queue is read again, and tells the list what became of a card that has left it, "already handled" included. Attending a guest call (§12) uses it too.
- Playwright: in `tests/e2e/cashier.spec.ts`, with the other tests that need an open day (§10).

## 12. The floor

- `/floor` (opened by `service.bill.open`, 375 px, `features/floor/`, EPIC-03/D7, D8, D10) shows the open guest calls, the table board and the open tabs. It follows v4's look, not its list of the waiter's own bills. `FloorScreen` reads who is signed in on the server (`getStaff`), because what is "yours" and what is locked depends on it; the API decides.
- **Tables** (`GET /api/v1/floor`): a tile per table by section, in the server's order, with free or occupied, its waiter, the bill's total, the one status the server picked, and "Calling" as its own badge. A tap opens the bill, or the one already there, and goes to it. A table assigned to another waiter is locked: it is not a button.
- **Reservations on the board** (`GET /api/v1/reservations/upcoming`, EPIC-05/D11): a table whose next booking starts within 3 hours shows "Reserved 20:00", the guest, the party and "Over 30 min late", also when it is occupied or locked. A section's header counts its bookings for any table, with the first one's time ("2 bookings at 19:00"). Times are on the venue's clock (`shared/venue-clock.ts`, as in §15).
  - They are asked for only when the person's screens include `/reservations`, so with the `lounge` flag off no request is sent. Answers still in the query cache are not shown then, nor after a 403, which is what a board open while the flag goes off gets.
  - The board never waits for them. If they can't be read the tables work as before, and a line says booked tables are not marked; if a later read fails, the last answer stays.
  - They are live through the frame's one listener (§7), on `floor`. What only time changes (a booking coming within 3 hours, a guest becoming late) shows at the next read.
- **Guest calls** (`GET /api/v1/calls`), for whoever holds `service.call.attend`; the section takes no room while there is none. "Attend" then opens the table as a tap would. A table assigned to another waiter can't be opened, so the waiter goes to its bill if it has one, and is otherwise told whose table it is.
- **Open tabs** (`GET /api/v1/tabs`), with "Open a tab", and "Move to a table" on the person's own: a picker of the free tables they may use, from the board. `OpenTabsSection` puts the same list on `/station/bar` for whoever holds `service.bill.open-tab` (`CurrentStaff.opensTabs`). That screen does not hear the `floor` topic, so what happens to other people's tabs shows there at the next read; the person's own tabs are live (§13).
- **Writes with no `Idempotency-Key`** (open a bill, open a tab, move a tab) go through `useOneAtATime`: a second tap sends nothing until the first is answered and the bill's screen is there. A tab whose request got no answer may have been opened, so the tabs are read before anything is sent again; a move is checked against the board.
- **Coming back:** Next keeps a screen, hidden, when someone goes on to a bill (Cache Components), state included. The floor clears its messages and closes its forms as it is left, in layout effect cleanups.
- Playwright: in `tests/e2e/cashier.spec.ts` (§10), the waiters at 375 px and the bartender at 768 px; the board's reservations, and the board with the lounge off for one waiter, in `tests/e2e/reservations.spec.ts`. Those tests take turns with "Share evenly" in `tables-admin.spec.ts`, which gives every table a waiter (`tests/e2e/support/tables-lock.ts`).

## 13. The bill

- `/floor/bills/[id]` (375 px, `BillScreen` in `features/floor/`, EPIC-03/D4, D8, D10) is one bill: its table or tab name, number, owner, total and "Not yet approved", then every round with its status. An approved round reads as its most urgent ticket does, in the board's words ("Ready to serve", "Preparing"; `roundStatus`), and lists its lines under each ticket with that ticket's own status.
- **Who opens it:** whoever holds `service.bill.open` or `service.bill.open-tab`, checked on the server by `requireBillScreen` (`server/staff.ts`), not by `/floor`'s `ScreenGuard`, which would refuse bartenders. The way back is the floor, or the bar queue for someone with no floor. The top bar says "Bill" (`titleForPath` in `shared/staff-navigation.ts`).
- **Who changes it:** its owner, while it is open. Anyone else, admin included, sees the rounds read-only (EPIC-03/D1).
- **"Take payment"** (§16) is under the total once something was ordered, for the owner, and on any bill for whoever holds `billing.payment.take-any`, such as admin (EPIC-04/D1). `requireBillScreen` says which (`takesPayment`), and whether they decide on discounts (`approvesDiscounts`, §16).
- **"Void bill"** (§16) is under it while the bill is open, with something ordered or not, for whoever holds `billing.bill.void`, on any bill. `requireBillScreen` says so too (`voidsBills`).
- **The total** here is before discounts, as `GET /api/v1/bills/{id}` sends it; the payment sheet has the one after them.
- **The menu** is `OrderableMenu` (§9). Slices do not import each other, so the route passes it to `BillScreen`. On a phone the round being made is under the menu, so adding an item never moves the menu under the thumb; a bar above the tabs says what is in the round and leads to it. From 1061 px the round is beside the menu, as in v4.
- **Which line the menu changes:** plus raises the serve's line without a note, as the API does. Minus lowers that line first, then the line added last, so a typed note is the last thing lost.
- **The draft** (`useDraft`, `view-models/draft.ts`): a tap shows at once and is saved behind it. One request runs at a time and says how a line should be, so quick taps join into the next request. These routes take no `Idempotency-Key`: after a request that got no answer the change is kept as "not saved yet", and the bill is read before anything is sent again. A change the API refuses is undone and said.
- **Send** waits for what is being saved, then goes through `useQueueAction` (§11). What it sends names the round's `version`, so a round the cashier sent back is a new request even when its lines are the same and the first send's answer was lost. `prices_changed` lists the old and new prices and `unavailable` marks the lines to remove; both stay until those lines go or the round is sent again.
- **A rejected round** is above the menu with its reason and note. "Edit" makes it the current round, where the reason stays in sight until it is sent.
- **Live updates:** a bartender does not hear `floor` (§7), so what others do to their own tab reaches them on their `user:{id}` topic: a round approved or rejected, a ticket ready or served, and the bill paid or voided (EPIC-03/D9). The bill is read each time its screen is shown.
- **"Mark served"** is on each ready ticket, in "Ready to serve" above the menu, the longest waiting first (`ReadyTickets`): on a phone the rounds are below the menu. It goes through `useQueueAction` (§11). The owner has it on a paid bill too, because the API serves there and the ticket would otherwise stay ready for ever; a voided bill's tickets are cancelled.
- Playwright: in `tests/e2e/cashier.spec.ts` (§10), the waiters at 375 px and the bartender at 768 px.

## 14. The notification inbox

- `NotificationInbox` (`features/notifications/`, EPIC-03/D7, D10) is at the top of every staff screen, for every role. Slices do not import each other, so `app/(staff)/layout.tsx` passes it to `StaffShell`, which draws it in a `<Suspense>` of its own: the screen never waits for it. It takes no room while it is empty or being read; a read that failed says so with "Try again", and the screen below works.
- Each notification has its title, its body if any, how long ago it came and "Dismiss". The newest two show, with "Show all" for the rest, so a phone keeps its room for the work.
- **Where it leads** (`destination` in `view-models/inbox.ts`): opening one does not dismiss it. It is a link only where this person can go. A page not built yet under a screen they have leads to that screen; anything else they cannot open is plain text. **A new page with an id** under a staff screen is added to `DETAIL_PAGES` there; a test fails until it is. A booking's notification (a room ready for an arrival, a folio paid too much) opens the booking (§20), for whoever has `/bookings`.
- **Dismiss** takes no `Idempotency-Key`. `record_changed` and `not_found` mean it is gone, so it is removed without an error; with no answer it stays, says why, and can be tried again. A dismissed one is drawn faint in its place until the taps stop for 0.6 s, so a double tap never reaches the next one.
- **Live:** it is kept current by `applyLivePayload` and `inboxAfterRead` (§7); it has no listener of its own. Next keeps the query cache when one person signs out and another signs in, so `claimInbox` empties an inbox that is someone else's.
- **Accessibility:** new ones are read out politely from a text of their own, "Dismiss" names its notification, and the focus of a row that goes moves to the next "Dismiss" (`useKeptFocus`).
- Playwright: in `tests/e2e/cashier.spec.ts` (§10), a waiter at 375 px and a bartender at 768 px.

## 15. Reservations

- `/reservations` (opened by `lounge.reservation.view`, 375 px and 768 px, `features/reservations/`, EPIC-05/D11, D16) is one screen for front desk, waiters and admin's Oversight (§3). It goes with the `lounge` flag, from the navigation and by address.
- **Views:** the Today, Coming up and Past chips, each with the count `GET /api/v1/reservations` gives for everyone's reservations. The rows are in the server's order: time, date and length, guest and party, place, status. While another view is read the chips keep their counts, and the old rows go at once.
- **Badges:** the status, and beside a booked one "Over 30 min late" (the server's `late`, as of the last read) or, in Past, "Not closed" (EPIC-05/D10).
- **Close** (`lounge.reservation.book`), on a booked row in any view, opens the `Sheet` (§16) with v4's two choices: Cancelled, with an optional note, or No-show. There is no deposit to return (DEC-0005). **Left without ordering** (`lounge.reservation.seat`), on a seated row, is one tap. The page hides each from someone without its permission (`CurrentStaff.booksReservations`, `seatsReservations`), and the API decides the rest: a no-show before the start, or a bill with an order on it (which the list does not say), is refused in the API's own words, in the sheet or on the row. Both go through `useQueueAction` (§11); what became of the reservation is said above the list, and its row takes the focus.
- **A waiter's Today** starts on "My tables": their tables, tables nobody has and bookings with no table yet, with "All" beside it. A reservation does not say whose its table is, so the screen reads that from the table board (`GET /api/v1/floor`). If the board can't be read, nothing is hidden and the screen says so. The other views show everyone's.
- **Phones** show when the API sends them (`lounge.reservation.contact`). Next keeps the query cache when one person signs out and another signs in, so the list is cached under the person's id.
- **Times** are on the venue's clock (`VENUE_TIME_ZONE`, ARCH-006 §8), whatever the device is set to.
- **Live:** through the frame's one listener (§7). All three roles hear `lounge`, where every `reservation.changed` goes; waiters and admin also hear `floor`, for who has which table.
- Playwright: `tests/e2e/reservations.spec.ts`, at phone and tablet width, a change by someone else within 3 seconds included. It takes turns with the other tests that need the tables to stay as they are (§12).

## 16. Taking payment

- `features/payments/` (EPIC-04/D2, D4, D10, D15) has one sheet, `PaymentSheet`, for a bill's own screen (375 px, §13) and `/cashier` (768 px, §10). It is `Sheet` from `@waldo/ui`, the app's one modal: along the bottom edge on a phone, in the middle from 640 px, with focus starting on its title and kept inside.
- **On a bill:** the route passes `TakePayment` to `BillScreen`, as it does the menu. It stays drawn once the bill is paid, so the sheet can say what was taken.
- **On `/cashier`:** "Open bills" lists every open bill and tab from `GET /api/v1/day/close`, by number, while a day is open. It is there for whoever holds `billing.payment.take-any` and `settings.day.close` (`CurrentStaff.paysOpenBills`). The list does not know which bills are fully served, so each has "Take payment", and the sheet says when it is locked.
- **What it shows** (`GET /api/v1/bills/{id}/payment`, read each time it opens): the total, after discounts and free items if any, the payments made, and either why payment is locked or the form. A signal (§7) opens a locked sheet by itself.
- **The form:** Cash, Telebirr and CBE Birr with the guest's phone number (below), Card (below), or "Enter by hand" (Telebirr, CBE Birr or Card, with a reference and a reason), an optional tip, and what to take from the guest with it. Only the API knows that a provider is set for Card; when it refuses a typed card for that, the form asks for the reason (DEC-0043).
- **Sending** goes through `useQueueAction` (§11), held above the sheet's contents: a payment that got no answer keeps its `Idempotency-Key` when the sheet is closed and opened again. The sheet can't be closed or changed while a payment is being sent. One whose answer was lost shows as paid once the bill is read again.
- **Charging the guest's phone** (`useCharges`, FEATURE-0410, EPIC-04/D8): "Charge" starts a charge on the chosen part. The API does not say beforehand which methods have a provider, so both are always offered. The sheet follows every charge that waits on the bill, from the part's `pendingCharge`, so one started on another device or before a reload is picked up: it reads each every 3 s while it is open and stops at a final state; a signal (§7) reads it sooner.
- **While one waits** (`ChargeWaiting`) the form's place says "Waiting for guest to approve", the amount, the masked phone, the time left and what the guest must do: approve on their phone, give a code that is typed here, or enter a code that is shown. Nothing else can be paid on that part; the other parts of a split bill can. The bill shows as paid only from the API's answer. The countdown never shows more than the charge's own time, because the device's clock may be off.
- **"Cancel the charge"** can come back as paid, or as no longer waiting; the sheet then reads the charge again and says what became of it.
- **One that failed** (`ChargeFailed`) says why over the form, which keeps the phone number for "Try again". A provider that can't be reached (a 503 with `provider_unavailable`, or a charge that failed for it) also offers the same method by hand.
- **A charge's `Idempotency-Key`** also belongs to the last charge seen on the part: another try after that one is over is a new request, even when the first one's answer was lost.
- **Card** (FEATURE-0411, DEC-0043) is charged the same way, with no phone number. While it waits, "Open the card form" is a link to the provider's form in a new tab, not a tab opened by script, which phones block after a request; only an `https` address is opened. It can be opened again while the charge waits, also after a reload. Closing the form or coming back pays nothing: only the API's answer does.
- **The typed POS reference** is always one tap from Card ("Type the POS reference"), because the API does not say beforehand whether Card has a provider. It comes before "Charge" and "Try again" once the provider can't be reached.
- **Splitting** (`SplitStep`, FEATURE-0403, EPIC-04/D3) is a step in the same sheet, in the payment form's place: evenly into 2 to 20 parts, or by item, where a part is chosen for every unit of every line. The lines come from `GET /api/v1/bills/{id}`, which the cashier may read too. Items in no part are listed, and nothing can be sent or paid from the step until there are none and every part has one. Leaving the step keeps the bill as it was. "Change the split" starts from how the items are split now; "Back to one part" undoes it.
- **The parts** (`BillParts`) show the amounts the API answers; the screen works out none. Each is "Due", "Paid" or "Waiting for the guest". The sheet opens on one that waits; otherwise the next due part is chosen. Any other due one can be, because guests don't pay in order; each is paid with the same form. The split buttons go once a part is paid or a charge is pending, and the sheet says why; a refusal from the API is said in its own words.
- **A split's `Idempotency-Key`** also belongs to the set of parts it replaces (`partSetOf`). A new round drops the parts (EPIC-04/D2), and the same split asked for again must not be answered with the first one's stored answer.
- **Discounts and free items** (`AdjustStep`, FEATURE-0404, EPIC-04/D5) are a step like the split: percent or birr off the whole bill or one line, or one line free, each with a reason (v4's, or "Other", which is typed). They need only that no part is paid and no charge is pending, so they are there while payment is locked too. A line that has one can't be chosen again. The bill's own are listed (`BillAdjustments`) with their reason, who asked, "Applied" or "Waiting for admin approval", and "Remove", which also withdraws one that waits. All amounts are the API's.
- **A discount drops the bill's parts**, so a split is lost: the sheet says so before, on the step and by the buttons, and after. The API's answer then has no parts, and reading the bill makes the one part to pay.
- **A discount's `Idempotency-Key`** also belongs to the parts and to how often the discounts changed while the sheet was there: the same discount applied, removed and applied again is a new request. A locked bill has no parts to tell by.
- **Above the limit** the total stays, payment is locked, and the sheet says what became of it once it is settled, also when it is opened again. The API leaves a declined or removed one out, so those two read the same. A bartender hears neither `floor` nor `cashier` (§7), so their sheet shows admin's decision when it is next opened.
- **Admin decides on the bill** that the `discount_needs_approval` notification opens (§14): `AdjustmentApprovals`, by "Take payment", lists what waits with "Approve" and "Decline", for whoever holds `billing.adjustment.approve`. When someone decided first (`record_changed`), it says so.
- **Voiding** (`VoidBill`, FEATURE-0405, EPIC-04/D6) has its own sheet, opened from the bill's screen only. It asks, says what a void does (the bill closes unpaid, its table is free or the tab is closed, what is not served is cancelled) and that it can't be undone, and needs a typed reason. A refusal (a payment, a waiting charge, a closed bill) is said there in the API's words. Once voided the sheet closes and the bill says so; the bill, the board, the tabs, the open bills and the approvals are read again. A void whose answer was lost shows as voided once the bill is read again. v4 also voids a single round; the specs do not.
- **Not there yet:** charge to room (0612).
- Playwright: in `tests/e2e/cashier.spec.ts` (§10), the waiter at 375 px and the cashier at 768 px, with the `simulated` provider for charges (`PAYMENTS_SIMULATED_ENABLED` in `tests/playwright.config.ts`); "Over the limit" with the cashier and admin, and admin's void, at 768 px.

## 17. Payment review and settings

- `features/payment-admin/` (EPIC-04/D10, D12, D15) has admin's two payment screens, both read through `@waldo/api-client`.
- **`/admin/payments`** (opened by `billing.payment.review`, under Money) lists what `GET /api/v1/payments/review` answers, oldest first: when, the bill or the room's folio (EPIC-06/D17), method, amount, tip, who took it, the reference, the reason, and "Manual" or "Overpayment". A card typed from the POS while a provider is set for Card is "Manual" too (DEC-0043). Times are on the venue's clock, as in §15.
- **"Mark reviewed"** goes through `useQueueAction` (§11) and takes the payment off the list. When someone else reviewed it first, that is said above the list, which is read again.
- **An overpayment** says how much to give back, its tip included, and that this is done outside the system (DEC-0042). There is no refund button.
- **`/admin/payment-settings`** (opened by `settings.payments.manage`, under Business setup) is one form: the discount limit in birr, and a provider or none for Card, Telebirr and CBE Birr. It offers the providers switched on in the deployment, and a saved one that is switched off, marked so. Under each method it says which provider new charges use now, or that staff enter it by hand only.
- **Saving** sends the version read and only the methods that changed: the API refuses a provider that is switched off, so one saved earlier would keep the limit from being saved. A refused provider is said beside its method in the API's words. After a lost race the form says so and shows the new settings, not what was typed.
- No signal says that the settings changed, so they are read each time the screen opens.
- Playwright: the review list in `tests/e2e/cashier.spec.ts` (§10), at desktop width. Saving the settings has component tests only: they are venue-wide, and would change what other tests charge and discount.

## 18. Rooms and rates

- `/admin/rooms` (`features/rooms-admin/`, opened by `inn.room.manage`, under Oversight; EPIC-06/D4 to D6, D26) is v4's "Rooms and rates": the room types, the rooms, and the check-in and check-out times. It goes with the `inn` flag, for admin too. The forms open beside the lists, as in §9, and follow the saved record as those do.
- **Room types:** the most guests, the rate per night in birr, a description and how many rooms each has. The form says that a new rate applies to the nights charged from now on. A type can't be removed in v1, so there is no button for it.
- **Rooms:** the number, floor, type and status. The status is only shown: the room board and housekeeping change it. A room has no rate of its own, unlike v4's. Until there is a room type no room can be added, and the screen says so.
- **A type change or a removal** the API refuses says why: the guests and dates of the bookings that hold the room (`room_has_booking`), or the first night its type would be short of rooms (`type_full`). A removal asks first, and sends the version it asked about.
- **After a lost race** the form says so and shows what is saved now, not what was typed. An open room that someone else removed says that.
- **The times** are one form. No signal says that they changed (EPIC-06/D23), so they are read each time the screen opens. The lists follow `room.changed` through the frame's listener (§7).
- Playwright: `tests/e2e/rooms-admin.spec.ts`, at desktop width. `feature-flags.spec.ts` switches the inn off for the whole venue, so tests that use the inn take turns with it (`tests/e2e/support/inn-lock.ts`). Saving the times has component tests only: they are venue-wide.

## 19. Housekeeping

- `/housekeeping` (375 px, `features/housekeeping/`, opened by `inn.room.clean`; EPIC-06/D20, D26) shows `GET /api/v1/inn/housekeeping`: the arrivals today with no room yet, counted per type, then the rooms by status, both in the server's order. A room has its number, type, floor, note, "Arrival today", and who last changed it and when. No guest is named.
- **The steps** are one tap each: "Start cleaning", "Room is clean", and "Fixed, back in service", which leaves the room to be cleaned. An occupied room has none. A room goes from "Needs cleaning" to ready only through "Cleaning", unlike v4's.
- **"Report a problem"** opens a sheet from any room that is not occupied or already out of order: Plumbing, Electrical or Other, and the details. The note sent is "Plumbing: shower is leaking", or the details alone for Other, at most 200 characters in all. The sheet is the screen's, not the card's, so what was typed stays when the room changes group, and it goes with the version on the board now.
- **Not `useQueueAction`** (§11): the route takes no `Idempotency-Key`, as the version guards it. Like it, `useRoomChange` keeps a card pending until the board is read again, and what became of a step is said above the group the room was in. That holds for all of `record_changed`, `not_allowed_now` and `room_occupied`.
- It is live on the `housekeeping` topic through the frame's listener (§7).
- Playwright: `tests/e2e/housekeeping.spec.ts`, in the phone project only. It holds the inn (§18).

## 20. The room board and bookings

- `features/front-desk/` holds front desk's inn screens, used at 768 px and in admin's Oversight (EPIC-06/D21, D26): `/rooms` (`inn.room.view`), `/bookings` and `/bookings/[id]` (`inn.booking.manage`). They go with the `inn` flag. Cancel and no-show (9.2), check-in of a saved booking, departure and moves (FEATURE-0610) and the folio (FEATURE-0611) have no button yet.
- **Every date, count and mark is the API's** ("Due out", "Overdue", "Late", "Not closed"), as of the last read; the browser's clock decides nothing. The words and colours the inn's screens share are in `shared/inn-words.ts`.
- **The room board:** the check-in and check-out times, the nights a type is overbooked, v4's chips with the API's counts, a tile for each room with its status, guest and arrival, a legend, and today's arrivals and departures beside the tiles. A chip chooses the tiles. An arrival with no room yet has no tile, so the board says that it is only in the list. A tile opens the booking of the guest in the room, or else of the one arriving; without the Bookings screen nothing opens. It is read each time the screen opens, because no signal says that the times changed (§18).
- **Bookings:** Arrivals, In house, Departures, Coming up and Past. The API searches the chosen list, once the typing stops. Past comes in pages with "Load more", and the focus moves to the first new row.
- **A booking** has the guest's phone, and their ID once it is taken; the board has neither. An address that names no booking says so.
- **"New booking"** (EPIC-06/D7, D8) is on `/bookings`, and on `/rooms` for whoever also has `/bookings`: the two screens have different permissions, and booking needs that one. The sheet waits for a fresh read of the board, for the inn's `today`, `currentNight` and times. A stay may start on `currentNight`, and the form says so while that is yesterday.
- **The free counts** come from `GET /api/v1/inn/availability` for the dates in the form: per type the rooms free on every night, or the nights it is full, and the rooms free for the whole stay. They are a help: a full type can still be chosen, and a chosen room stays when other dates take it away, so that the API's refusal can name the night, the booking in the way or the room's note. A refusal keeps what was typed.
- **"Book and check in"**, for a stay that can start now, is two requests, each through `useQueueAction` (§11) with a key of its own. Once the booking is saved, only the check-in is sent again. When check-in is refused, the booking opens and says why. When no answer came, the form is locked and only the very same request can go again: with anything changed it would be a second booking. The `conflict` with no `reason`, for a retry that overtook the first copy, counts as no answer.
- **"Change"** (EPIC-06/D9) sends the whole booking with its version, not through `useQueueAction`. The API's counts include the booking itself, so the form gives its own nights back to its type. After check-in only the guest's details and the ID can change. When someone else was first, the form says so and shows what is saved now.
- **For check-in of a saved booking** (10.1), `IdFields` and `ReadyRoomField` are parts of their own.
- **Cache:** the answers hold phones and balances that not everyone may see, so they are cached under the person's id, as in §15.
- **Live:** through the frame's one listener (§7), on `frontdesk`.
- Playwright: `tests/e2e/inn-bookings.spec.ts` for the booking form and `tests/e2e/room-board.spec.ts`, both at tablet width. In the second, for a guest who is due out today at any hour, it sets the check-out time to 23:59 and puts it back, so every test that uses the inn must hold it (§18).
