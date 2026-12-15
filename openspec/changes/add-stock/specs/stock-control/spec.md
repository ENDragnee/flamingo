# Spec Delta

## Purpose

Keeps an honest count of what the bar and the kitchen hold: what came in, what was used, what was thrown away, and what is running low.

## ADDED Requirements

### Requirement: Stock items
Admin SHALL be able to add, edit and archive stock items. Each stock item SHALL have a name unique across the venue, a station (bar or kitchen), a base unit (ml, g or piece), an optional pack size and pack name, a low-stock level, and a loss percentage that defaults to 0.

#### Scenario: Add a spirit
- **WHEN** admin adds "Johnnie Walker Black", station bar, unit ml, pack "bottle" of 750 ml, low at 1,500 ml
- **THEN** the item appears on the bar stock list with 0 ml on hand

#### Scenario: Draft beer with line loss
- **WHEN** admin adds "Habesha draft", station bar, unit ml, pack "keg" of 50,000 ml, loss 12%
- **THEN** the item shows "12% line loss" on the stock list

#### Scenario: Duplicate name
- **WHEN** admin adds a stock item named "Injera" and "Injera" already exists
- **THEN** the item is not created and admin is told the name is taken

### Requirement: Archive instead of delete
A stock item that has any movement SHALL NOT be deleted. Admin SHALL be able to archive it, which hides it from stock lists and from new recipes. A stock item MUST NOT be archived while a serve's recipe still uses it.

#### Scenario: Archive a discontinued spirit
- **WHEN** admin archives "Hennessy VS", which has past deliveries and is in no recipe
- **THEN** it leaves the stock list and its past movements stay in the ledger

#### Scenario: Archive an item still in a recipe
- **WHEN** admin tries to archive "Campari" while the Negroni recipe uses it
- **THEN** the item stays and admin is told which serves use it

### Requirement: Who sees stock
Admin SHALL see all stock. A bartender SHALL see only bar stock and kitchen staff only kitchen stock. Other roles MUST NOT see stock screens.

#### Scenario: Kitchen opens stock
- **WHEN** kitchen staff open the stock screen
- **THEN** only kitchen stock items are listed

#### Scenario: Waiter tries the stock screen
- **WHEN** a waiter's session requests the stock list
- **THEN** the request is refused

### Requirement: Stock levels shown in packs and units
The stock screen SHALL show each item's amount on hand in its base unit and, where it has a pack size, as whole packs plus the amount left over.

#### Scenario: Spirit on hand
- **WHEN** "Johnnie Walker Black" has 4,160 ml on hand with a 750 ml bottle
- **THEN** the screen shows "4,160 ml" and "5 bottles + 410 ml"

### Requirement: Receive a delivery
Admin SHALL be able to record a delivery for a stock item, entered in packs or in base units. The amount on hand SHALL rise by the amount received.

#### Scenario: Case of beer delivered
- **WHEN** admin receives 1 case of 24 bottles of "St. George" (330 ml each, counted in pieces)
- **THEN** "St. George" on hand rises by 24 pieces

### Requirement: Log waste
Admin SHALL be able to log waste on any stock item, a bartender on bar stock and kitchen staff on kitchen stock. Waste MUST have an amount and a reason, and SHALL lower the amount on hand.

#### Scenario: Dropped glass
- **WHEN** a bartender logs 40 ml of "Johnnie Walker Black" as waste with reason "Dropped glass"
- **THEN** on hand falls by 40 ml and the waste shows on the item with that reason

#### Scenario: Waste without a reason
- **WHEN** kitchen staff log 500 g of "Beef, lean" as waste with no reason
- **THEN** nothing is recorded and the reason field is flagged

### Requirement: Stock count
Admin SHALL be able to enter a physically counted amount for a stock item. When the count differs from the amount on hand, the system SHALL record the difference as a count correction, and admin MUST enter a reason.

#### Scenario: Count finds less than expected
- **WHEN** the system shows 9,200 ml of "Habesha draft" and admin counts 8,700 ml with reason "Keg line flushed"
- **THEN** on hand becomes 8,700 ml and a correction of −500 ml is recorded with that reason

#### Scenario: Count matches
- **WHEN** admin counts exactly the amount on hand
- **THEN** no correction is recorded and no reason is asked for

### Requirement: Permanent stock ledger
Every change to stock (delivery, use by a ticket, waste, count correction) SHALL be recorded with the item, the signed amount, the staff member, the time and the business day. Stock ledger entries MUST NOT be edited or deleted by any role; a mistake SHALL be corrected by a new entry.

#### Scenario: Wrong delivery entered
- **WHEN** admin recorded 2 kegs instead of 1 and wants to fix it
- **THEN** the delivery entry stays and admin records a count correction with a reason

#### Scenario: Ledger always matches on hand
- **WHEN** admin opens an item's history
- **THEN** the entries add up to the amount on hand

### Requirement: Low stock
A stock item SHALL be marked "Low" when its amount on hand is at or below its low-stock level. When an item becomes low, the system SHALL alert admin and the staff of its station, once until it rises above the level again.

#### Scenario: Keg runs low during service
- **WHEN** a pour takes "Habesha draft" from 30,200 ml to 29,640 ml and its low level is 30,000 ml
- **THEN** the item shows "Low" and every bartender and admin get one "Low stock: Habesha draft" alert

#### Scenario: Low list first
- **WHEN** a bartender opens the stock screen with two low items
- **THEN** the two low items are listed first and a "Low" filter shows only them

### Requirement: Usage today
For each stock item, the stock screen SHALL show how much was used by tickets and how much was logged as waste in the current business day.

#### Scenario: Bartender checks a bottle
- **WHEN** 12 singles of "Johnnie Walker Black" were poured today and one 40 ml was logged as waste
- **THEN** the item shows "used 480 ml today · waste 40 ml"

### Requirement: Stock changes in the audit log
Waste, count corrections and changes to a stock item's loss percentage SHALL write an audit entry with the staff member, the item, the amount and the reason.

#### Scenario: Count correction audited
- **WHEN** admin records a count correction of −500 ml on "Habesha draft"
- **THEN** the audit log shows the correction, admin, the time and the reason
