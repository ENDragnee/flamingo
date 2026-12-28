# Proposal

## Why

Admin needs one place to see how the night is going and how the business is doing across the bar, kitchen, lounge and rooms. v0 had a small dashboard and two revenue breakdowns.

## What Changes

- A live admin dashboard for today.
- Revenue reports by payment method, waiter, station, section and rooms, for any date range.
- Tips report, and an exceptions report: discounts, comps, voids, manual payments, overpayments and cash differences.
- An audit log viewer.
- CSV downloads of each report and of the filtered audit log.

## Capabilities

### New Capabilities
- `reporting`: admin dashboard, business reports and the audit log viewer

### Modified Capabilities
- None

## Depends On

- `add-bill-payment`, `add-inn-stays`, `add-lounge-reservations` (the data being reported)
- `add-staff-access` (audit log)

## Impact

- Read-only queries over bills, payments, folios, reservations and audit entries.
- Admin Overview, Reports and Activity log screens.
- No new table or migration; one audit action, `report.exported`.
