# Proposal

## Why

Orders need a menu that knows which station makes each item, and a floor plan that knows which waiter covers which table. v0 had one kitchen for everything and a flat list of tables. Flamingo has a separate bar and kitchen and several areas (bar, lounge, VIP, restaurant).

## What Changes

- Menu items have a category, availability, a station (bar or kitchen), and one or more serves with their own price in ETB: a whisky sells as Single, Double or Bottle (from the v2 prototype).
- Admin manages menu items, serves, categories (one level of sub-categories) and sold-out status (carried over from v0). Kitchen staff and bartenders mark their own station's items sold out.
- Admin manages sections (for example Bar, Lounge, VIP, Terrace, Restaurant) and the tables in each.
- Admin assigns waiters to tables, with "share evenly" (carried over from v0). A waiter who is deactivated or given another role loses their tables.

## Capabilities

### New Capabilities
- `menu-catalog`: menu items, categories, prices, availability and the station that prepares each item
- `venue-layout`: sections, tables and waiter-to-table assignment

### Modified Capabilities
- None

## Depends On

- `add-staff-access` (roles, audit log)

## Impact

- Uses the menu and floor tables already in the schema (`MenuCategory`, `MenuItem`, `MenuServe`, `Section`, `DiningTable`).
- Admin screens: Menu, Tables and sections. A read-only menu for every staff role that orders.
- Hooks into epic 1's staff management: deactivating a waiter or changing their role unassigns their tables.
- Each table gets its QR code value when it is created; epic 8 prints and replaces it.
