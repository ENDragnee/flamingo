# Spec Delta

## Purpose

Keeps a permanent record of sensitive actions, especially anything that changes money, so managers can see who did what and why.

## ADDED Requirements

### Requirement: Audited actions
The system SHALL write an audit entry for: sign-in failures, staff account changes, round rejections, voids, discounts, comps, payments, refunds or reversals, folio postings, and price changes.

#### Scenario: Price change
- **WHEN** admin changes a menu item's price
- **THEN** an audit entry records the item, old price, new price, admin and time

### Requirement: Audit entry contents
Each audit entry SHALL record the time, the staff member, the action, the affected record, the values before and after where relevant, and the reason when one is required.

#### Scenario: Void with reason
- **WHEN** admin voids a bill with the reason "Guest left before ordering"
- **THEN** the entry shows the bill, admin, time and that reason

### Requirement: Append-only
Audit entries MUST NOT be edited or deleted by any role. A mistake SHALL be corrected only by a new action that creates its own entry.

#### Scenario: Attempt to delete an entry
- **WHEN** any staff member, including admin, tries to delete an audit entry
- **THEN** the request is refused and the entry stays
