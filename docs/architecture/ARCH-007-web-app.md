---
id: ARCH-007
title: The web app
status: draft
updated: 2026-12-19
---

# ARCH-007 · The web app

How `apps/web` is organised: routes, features and shared code.

```text
apps/web/src/
├── app/
│   ├── (public)/            /, /menu, /t/[qrCode], /request/room, /request/lounge
│   ├── (auth)/              /sign-in, /change-password
│   ├── (staff)/             layout: role nav from capabilities, inside <Suspense>
│   │   ├── floor/           waiter: table board, bill, tabs, calls
│   │   ├── station/[station]/ bar and kitchen kanban
│   │   ├── cashier/         approval queue, payments, day close
│   │   ├── rooms/  bookings/  housekeeping/
│   │   └── admin/           today, approvals, menu, stock, staff, reports, audit
│   └── api/[[...route]]/route.ts   createApiHandler() from @waldo/api
├── features/<feature>/      components, hooks, view models (isolated slices)
├── shared/                  api-client setup, realtime hook, query client, layout bits
└── proxy.ts                 cookie-presence redirect only (D3)
```

Screen widths follow `openspec/config.yaml`: waiter screens are checked at 375 px, station screens at 768 px.
