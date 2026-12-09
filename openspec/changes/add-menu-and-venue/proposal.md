# Proposal

## Why

Orders need a menu that knows which station makes each item, and a floor plan that knows which waiter covers which table. v0 had one kitchen for everything and a flat list of tables. Flamingo has a separate bar and kitchen and several areas (bar, lounge, VIP, restaurant).

## What Changes

- Menu items have a category, a price in ETB, availability, and a station: bar or kitchen.
- Admin manages menu items, categories and sold-out status (carried over from v0).
- Admin manages sections (for example Bar, Lounge, VIP, Terrace, Restaurant) and the tables in each.
- Admin assigns waiters to tables, with "share evenly" (carried over from v0).

## Capabilities

### New Capabilities
- `menu-catalog`: menu items, categories, prices, availability and the station that prepares each item
- `venue-layout`: sections, tables and waiter-to-table assignment

### Modified Capabilities
- None

## Depends On

- `add-staff-access` (roles, audit log)

## Impact

- New tables for categories, menu items, sections, tables and assignments.
- Admin screens: Menu, Tables and sections.
