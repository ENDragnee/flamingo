# Spec Delta

## Purpose

Keeps an honest count of what the bar and the kitchen hold: what came in, what was used, what was thrown away, and what is running low.

## ADDED Requirements

### Requirement: Stock items

Admin SHALL be able to add and edit stock items. Each stock item SHALL have a name unique across the venue, archived items included, a station (bar or kitchen), an optional category, a base unit (ml, g or piece), an optional pack size and pack name, a low-stock level, and a loss percentage from 0 to 50 that defaults to 0. A stock item's station and unit MUST NOT change once it has stock or is in a recipe.

#### Scenario: Add a spirit

- **WHEN** admin adds "Johnnie Walker Black", station bar, unit ml, pack "bottle" of 750 ml, low at 1,500 ml
- **THEN** the item appears on the bar stock list with 0 ml on hand and "Never counted"

#### Scenario: Draft beer with line loss

- **WHEN** admin adds "Habesha draft", station bar, unit ml, pack "keg" of 50,000 ml, loss 12%
- **THEN** the item shows "12% line loss" on the stock list

#### Scenario: Duplicate name

- **WHEN** admin adds a stock item named "Injera" and "Injera" already exists
- **THEN** the item is not created and admin is told "There is already a stock item named Injera"

#### Scenario: Duplicate of an archived item

- **WHEN** admin adds "Hennessy VS" and an archived "Hennessy VS" exists
- **THEN** the item is not created and admin is told to restore the archived one instead

#### Scenario: Station change once in use

- **WHEN** admin changes "Berbere", which has stock on hand, from the kitchen to the bar
- **THEN** the change is refused and admin is told the station and unit cannot change once the item has stock or is in a recipe

### Requirement: Archive instead of delete

A stock item SHALL NOT be deleted. Admin SHALL be able to archive it, which hides it from stock lists, refuses new movements on it and keeps it out of new recipes, and to restore it. A stock item MUST NOT be archived while a live serve's recipe uses it.

#### Scenario: Archive a discontinued spirit

- **WHEN** admin archives "Hennessy VS", which has past deliveries and is in no recipe
- **THEN** it leaves the stock list and its past movements stay in its history

#### Scenario: Archive an item still in a recipe

- **WHEN** admin tries to archive "Campari" while the Negroni recipe uses it
- **THEN** the item stays and admin is told which serves use it

#### Scenario: Restore an archived item

- **WHEN** admin restores the archived "Hennessy VS"
- **THEN** it is back on the bar stock list with the amount it had when archived

### Requirement: Who sees stock

Admin SHALL see all stock. A bartender SHALL see only bar stock and kitchen staff only kitchen stock. Other roles MUST NOT see stock screens or stock lists. A request from someone not allowed SHALL be refused before what it sent is read.

#### Scenario: Kitchen opens stock

- **WHEN** kitchen staff open the stock screen
- **THEN** only kitchen stock items are listed

#### Scenario: Waiter tries the stock screen

- **WHEN** a waiter's session requests the stock list
- **THEN** the request is refused

#### Scenario: Cashier tries the stock list

- **WHEN** a cashier's session requests the stock list
- **THEN** the request is refused, and the cashier's navigation has no Stock

#### Scenario: Bad body from someone not allowed

- **WHEN** a waiter's session sends a delivery with a body that is not valid
- **THEN** the request is refused as not allowed, not as a bad body

### Requirement: Stock levels shown in packs and units

The stock screen SHALL show each item's amount on hand in its base unit and, where it has a pack size, as whole packs plus the amount left over.

#### Scenario: Spirit on hand

- **WHEN** "Johnnie Walker Black" has 4,160 ml on hand with a 750 ml bottle
- **THEN** the screen shows "4,160 ml" and "5 bottles + 410 ml"

### Requirement: Receive a delivery

Admin SHALL be able to record a delivery for a stock item, entered in packs or in base units, with an optional note. The amount on hand SHALL rise by the amount received. An archived item MUST NOT take a delivery.

#### Scenario: Case of beer delivered

- **WHEN** admin receives 1 case of 24 bottles of "St. George" (counted in pieces)
- **THEN** "St. George" on hand rises by 24 pieces

#### Scenario: Delivery in base units

- **WHEN** admin receives 2,500 g of "Berbere", which comes in 1 kg packs
- **THEN** "Berbere" on hand rises by 2,500 g

### Requirement: Log waste

Admin SHALL be able to log waste on any stock item, a bartender on bar stock and kitchen staff on kitchen stock. Waste MUST have an amount and a reason, and SHALL lower the amount on hand.

#### Scenario: Dropped glass

- **WHEN** a bartender logs 40 ml of "Johnnie Walker Black" as waste with reason "Dropped glass"
- **THEN** on hand falls by 40 ml and the waste shows in the item's history with that reason

#### Scenario: Waste without a reason

- **WHEN** kitchen staff log 500 g of "Beef, lean" as waste with no reason
- **THEN** nothing is recorded and the reason field is flagged "Enter why it was wasted"

#### Scenario: Bartender logs kitchen waste

- **WHEN** a bartender logs waste on "Injera"
- **THEN** the request is refused and nothing is recorded

### Requirement: Stock count

Admin SHALL be able to enter a physically counted amount for a stock item at any time. When the count differs from the amount on hand, the system SHALL record the difference as a count correction, and admin MUST enter a reason. When the amount on hand changed while admin was counting, the system SHALL show the new amount and ask admin to confirm the count. Every count SHALL record when the item was last counted.

#### Scenario: Count finds less than expected

- **WHEN** the system shows 9,200 ml of "Habesha draft" and admin counts 8,700 ml with reason "Keg line flushed"
- **THEN** on hand becomes 8,700 ml and a correction of −500 ml is recorded with that reason

#### Scenario: Count matches

- **WHEN** admin counts exactly the amount on hand
- **THEN** no correction is recorded, no reason is asked for, and the item shows when it was counted

#### Scenario: Count during service

- **WHEN** admin read 9,200 ml of "Habesha draft", a pint is poured, and admin then saves a count of 8,700 ml
- **THEN** the count is not saved yet and admin is told the stock moved to 8,640 ml and asked to confirm

### Requirement: Permanent stock ledger

Every change to stock (delivery, use by a ticket, waste, count correction) SHALL be recorded with the item, the signed amount, the staff member, the time and the business day. Stock ledger entries MUST NOT be edited or deleted by any role; a mistake SHALL be corrected by a new entry. An item's history SHALL list its entries newest first, a page at a time, with the amount on hand after each.

#### Scenario: Wrong delivery entered

- **WHEN** admin recorded 2 kegs instead of 1 and wants to fix it
- **THEN** the delivery entry stays and admin records a count with a reason

#### Scenario: Ledger always matches on hand

- **WHEN** admin opens an item's history
- **THEN** the entries add up to the amount on hand, and each shows the amount on hand after it

#### Scenario: History pages

- **WHEN** an item has 120 entries and admin reads its history page by page
- **THEN** there are three pages, and every entry appears exactly once

### Requirement: Low stock

A stock item SHALL be marked "Low" when its amount on hand is at or below its low-stock level. When an item becomes low, the system SHALL alert admin and the staff of its station once; when it rises above the level again, the alert SHALL be cleared, and the next fall alerts again.

#### Scenario: Keg runs low during service

- **WHEN** a pour takes "Habesha draft" from 30,200 ml to 29,640 ml and its low level is 30,000 ml
- **THEN** the item shows "Low" and every bartender and admin get one "Low stock: Habesha draft, 29,640 ml left" alert

#### Scenario: Alert after a delivery and a second crossing

- **WHEN** "Habesha draft" is low, a keg is received, and later pours take it below its low level again
- **THEN** the first alert is cleared by the delivery and one new alert is sent on the second fall

#### Scenario: Low list first

- **WHEN** a bartender opens the stock screen with two low items
- **THEN** the two low items are listed first and a "Low" filter shows only them

### Requirement: Usage today

For each stock item, the stock screen SHALL show how much was used by tickets and how much was logged as waste in the current business day. When no day is open, it SHALL show the last closed day's figures, marked with that day's date.

#### Scenario: Bartender checks a bottle

- **WHEN** 12 singles of "Johnnie Walker Black" were poured today and one 40 ml was logged as waste
- **THEN** the item shows "used 480 ml today · waste 40 ml"

#### Scenario: Pour after midnight

- **WHEN** at 01:00 a single is poured while 13 December's business day is still open
- **THEN** it counts in 13 December's "used today"

### Requirement: Never counted

The stock screen SHALL warn while any listed stock item has never been counted, so the venue enters opening counts before switching stock tracking on.

#### Scenario: Warning before the first count

- **WHEN** admin has added 30 stock items and counted 28
- **THEN** the stock screen warns that 2 items have never been counted, and the warning goes once both are counted

### Requirement: Stock changes in the audit log

Stock items added, edited, archived or restored, deliveries, waste and count corrections SHALL write an audit entry with the staff member, the item, the amounts and the reason. A count that matches and stock used by tickets SHALL NOT write one.

#### Scenario: Count correction audited

- **WHEN** admin records a count correction of −500 ml on "Habesha draft"
- **THEN** the audit log shows the correction, admin, the time and the reason

#### Scenario: Loss change audited

- **WHEN** admin changes the loss of "Habesha draft" from 12% to 10%
- **THEN** the audit log shows both values

### Requirement: Stock screen updates live

An open stock screen SHALL show a change to its items within 3 seconds, whoever made it.

#### Scenario: Stock screen updates live

- **WHEN** one bartender has the stock screen open and another marks a pint of "Habesha draft" ready
- **THEN** the first screen shows the lower amount within 3 seconds
