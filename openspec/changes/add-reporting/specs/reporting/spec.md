# Spec Delta

## Purpose

Gives admin a live view of today's operations and reports on revenue, staff and exceptions over any period.

## ADDED Requirements

### Requirement: Admin only
Dashboard and reports SHALL be available only to holders of the reporting permissions, which no system role but admin holds. The audit log viewer SHALL be available only to holders of `staff.audit.view`. A refusal SHALL come before the request's query is read. While the `reporting` module is switched off, the dashboard and reports SHALL be refused and hidden, and the audit log viewer SHALL stay.

#### Scenario: Cashier opens reports
- **WHEN** a cashier tries to open the reports screen
- **THEN** access is refused

#### Scenario: Waiter opens the audit log
- **WHEN** a waiter asks for the audit log
- **THEN** access is refused

#### Scenario: Bad query from someone not allowed
- **WHEN** a cashier asks for the revenue report with `from` set to "yesterday"
- **THEN** the answer is 403, not a validation error

#### Scenario: Reports switched off
- **WHEN** admin switches the `reporting` module off and opens the dashboard
- **THEN** it is refused with `module-off`, the Overview and Reports screens are not in the navigation, and the audit log still opens

### Requirement: Today dashboard
The dashboard SHALL show for its day, which is the open business day or, when none is open, the last closed one marked closed: revenue split into bar, kitchen and rooms, tips, expected cash while the day is open, and money received by method. It SHALL show now: open bills, occupied tables of total, open tabs, rounds awaiting cashier, tickets waiting, late and ready in the bar and in the kitchen, open customer calls, rooms occupied of total, arrivals, departures, lounge reservations, and adjustments and payments waiting for admin. It SHALL update while it is open.

#### Scenario: New payment
- **WHEN** a 690 ETB payment is recorded
- **THEN** today's revenue on an open dashboard rises by 690 ETB

#### Scenario: After midnight
- **WHEN** the business day opened on 13 December is still open at 01:00 on 14 December and a 500 ETB bill is paid
- **THEN** the dashboard shows 13 December's day, and its revenue includes the 500 ETB

#### Scenario: Day closed
- **WHEN** the cashier closes the day and no new day is open
- **THEN** the dashboard shows the closed day's figures marked "Closed" with its close time, and its open bills, tabs and rounds are 0

#### Scenario: Round sent
- **WHEN** a waiter sends a round while admin has the dashboard open
- **THEN** rounds awaiting cashier rises by one without a reload

#### Scenario: Inn switched off
- **WHEN** the `inn` module is off and admin opens the dashboard
- **THEN** it shows no rooms, arrivals or departures, and revenue still counts the room nights already posted

#### Scenario: Needs you
- **WHEN** a waiter's discount waits for approval and a manual payment waits for review
- **THEN** the dashboard lists one adjustment to approve and one payment to review

### Requirement: Report dates
A report range SHALL be a start and an end local date in the venue's time zone, both included, of at most 366 days. A bill's and a payment's money SHALL count on the date of the business day it belongs to, a room night on its night's date, and an audit entry on the local date it was written. Presets SHALL count from the open business day's date, or today's local date when none is open, with weeks from Monday to Sunday.

#### Scenario: Payment after midnight
- **WHEN** a bill is paid at 01:00 on 14 December in the business day opened on 13 December
- **THEN** a report for 13 December counts it and one for 14 December does not

#### Scenario: Room night dates
- **WHEN** a guest stays 12 to 14 December and the nights are posted on 12 and 13 December
- **THEN** a report for 13 December counts one night

#### Scenario: Range too long
- **WHEN** admin asks for a report from 1 January 2026 to 31 January 2027
- **THEN** it is refused with "Choose at most 366 days"

#### Scenario: Dates the wrong way round
- **WHEN** admin asks for a report from 10 December to 3 December
- **THEN** it is refused with "The end date is before the start date"

#### Scenario: Open day in the range
- **WHEN** admin views this week's revenue while today's day is open
- **THEN** today's figures are included and the report says they change until the day is closed

### Requirement: Revenue reports
Admin SHALL see revenue for a chosen date range broken down by bill owner, by station (bar or kitchen), by section, by day, and room-night revenue with the nights sold, and the money received by payment method beside it. Station revenue SHALL share each bill's paid amount among its lines in proportion to their amounts after item discounts, so that bar and kitchen add up exactly.

#### Scenario: Station split
- **WHEN** admin views last week's revenue by station
- **THEN** bar and kitchen revenue are shown separately and add up to food-and-drink revenue

#### Scenario: Station split with a bill discount
- **WHEN** a bill of 600 ETB of drinks and 400 ETB of food gets a 10% bill discount and is paid 900 ETB
- **THEN** the bar has 540 ETB and the kitchen 360 ETB

#### Scenario: Santim left over
- **WHEN** a bill of two 100 ETB drinks and one 100 ETB dish gets a 100 ETB bill discount and is paid 200 ETB
- **THEN** the bar has 133.34 ETB and the kitchen 66.66 ETB

#### Scenario: Section and owner
- **WHEN** Hana's 1,000 ETB bill on a Lounge table is paid
- **THEN** 1,000 ETB is under Hana and under Lounge

#### Scenario: Tab with no table
- **WHEN** a bartender's tab is paid without being moved to a table
- **THEN** its revenue is under "Tabs" in the section breakdown

#### Scenario: Room nights
- **WHEN** a guest stays 12 to 14 December at 2,400 ETB a night
- **THEN** room-night revenue for 12 to 13 December is 4,800 ETB for 2 nights at an average of 2,400 ETB

#### Scenario: Money received by method
- **WHEN** a day has 600 ETB of cash and 400 ETB of Telebirr on bills, a 900 ETB bill charged to a room, and a 900 ETB cash payment on that folio
- **THEN** money received shows 1,500 ETB cash and 400 ETB Telebirr with 900 ETB charged to rooms beside it, and food-and-drink revenue is 1,900 ETB

### Requirement: Revenue rules
Revenue SHALL count paid amounts after discounts and comps, SHALL exclude tips, overpayments and voided bills, SHALL count a charged-to-room bill once, when it is charged, while its room charge is not reversed, and SHALL count a room night while it is not reversed.

#### Scenario: Room charge then folio payment
- **WHEN** a 900 ETB bill is charged to a room and the guest later pays the folio
- **THEN** the 900 ETB is counted once, as food-and-drink revenue on the day it was charged

#### Scenario: Tip is not revenue
- **WHEN** a 1,100 ETB card payment is taken with a 100 ETB tip
- **THEN** revenue rises by 1,100 ETB and tips by 100 ETB

#### Scenario: Voided bill
- **WHEN** admin voids a bill with 800 ETB of served items
- **THEN** revenue does not include it

#### Scenario: Overpayment
- **WHEN** a Telebirr confirmation arrives for a part already paid in cash
- **THEN** revenue counts the part once, and the overpayment is listed apart in money received

#### Scenario: Reversed night
- **WHEN** the night of 13 December is reversed on the folio
- **THEN** room-night revenue for 13 December no longer includes it

#### Scenario: Room charge reversed
- **WHEN** a 900 ETB room charge with a 50 ETB tip is reversed and not moved to another room
- **THEN** the day it was charged loses 900 ETB of revenue and 50 ETB of tips, and the reversal is an exception

#### Scenario: Room charge moved
- **WHEN** a 900 ETB room charge is moved to the right room
- **THEN** it is still counted once, 900 ETB, on the day it was charged

### Requirement: Tips report
Admin SHALL see tips per bill owner for a date range, with the cash part and the number of paid bills.

#### Scenario: Waiter tips
- **WHEN** admin views this month's tips
- **THEN** each waiter and bartender is listed with their tip total in ETB

#### Scenario: Tip on a room charge
- **WHEN** a waiter's bill is charged to a room with a 100 ETB tip
- **THEN** the waiter's tips include the 100 ETB on the day it was charged

### Requirement: Exceptions report
Admin SHALL see every discount, comp, void, rejected round, manual payment, overpayment, cash-drawer difference and folio reversal in a date range, with staff member, amount where there is one, and reason, filtered by kind and staff member, newest first in pages.

#### Scenario: Discounts this week
- **WHEN** admin views this week's exceptions filtered to discounts
- **THEN** each discount is listed with who gave it, the amount, the reason and who approved it if needed

#### Scenario: Manual payments to review
- **WHEN** admin filters exceptions to manual payments
- **THEN** each manual payment is listed with its method, reference, reason and staff member

#### Scenario: Rejected round
- **WHEN** the cashier rejects a round as "Item unavailable" and the waiter sends it again
- **THEN** the rejection is listed with the cashier, the reason and the bill

#### Scenario: Cash difference
- **WHEN** a day closes 150 ETB short with the note "Change given twice"
- **THEN** it is listed as a cash difference of −150 ETB with who closed the day and the note

#### Scenario: Void
- **WHEN** admin voids a bill with 800 ETB of served items, giving a reason
- **THEN** the void is listed with admin, 800 ETB and the reason

#### Scenario: Left without ordering
- **WHEN** a seated reservation leaves without ordering and its empty bill is closed
- **THEN** no void is listed for it

#### Scenario: Folio reversal
- **WHEN** front desk reverses a wrong room charge with a reason
- **THEN** the reversal is listed with front desk, the amount and the reason

#### Scenario: Long list
- **WHEN** a month has 120 exceptions
- **THEN** the first page lists the newest 50, and the next pages the rest, with none twice

### Requirement: Audit log viewer
Admin SHALL be able to browse and filter audit entries by date, staff member, action or group of actions, record, and outcome, newest first in pages, and see an entry's changes. The viewer MUST NOT offer editing or deleting.

#### Scenario: Filter by staff member
- **WHEN** admin filters the audit log to one cashier for yesterday
- **THEN** only that cashier's entries from yesterday are shown

#### Scenario: Money changes
- **WHEN** admin filters the audit log to money changes
- **THEN** only payment, adjustment, void, day and folio entries are shown

#### Scenario: History of one record
- **WHEN** admin opens the audit history of one booking
- **THEN** every entry for that booking is listed, and each shows the fields it changed

#### Scenario: No editing
- **WHEN** admin views an audit entry
- **THEN** there is no way to change or delete it

### Requirement: Exports
Admin SHALL be able to download each report and the filtered audit log as a CSV file. Text SHALL never be read as a spreadsheet formula, an export SHALL be limited to 10,000 rows, and every export SHALL be recorded in the audit log.

#### Scenario: Export revenue
- **WHEN** admin downloads last week's revenue
- **THEN** the file has one row per date with bar, kitchen, room nights, revenue, tips and money received by method, adding up to the report

#### Scenario: Text that looks like a formula
- **WHEN** a tab is named `=HYPERLINK("x")` and its bill appears in an export
- **THEN** the spreadsheet shows the name as text

#### Scenario: Too many rows
- **WHEN** admin exports a year of the audit log with no filter and it holds 40,000 entries
- **THEN** it is refused with "Over 10,000 rows: choose a shorter range or a filter"

#### Scenario: Export is recorded
- **WHEN** admin downloads the exceptions for a week
- **THEN** the audit log has a `report.exported` entry with admin, the report, the dates and the number of rows
