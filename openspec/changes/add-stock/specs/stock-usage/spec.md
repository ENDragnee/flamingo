# Spec Delta

## Purpose

Ties the menu to stock: each serve says what it uses, the bar and the kitchen use stock as they prepare tickets, and an item that can no longer be made comes off the menu by itself.

## ADDED Requirements

### Requirement: Recipes per serve

Admin SHALL be able to set, for each serve of a menu item, the stock items and amounts one serve uses. A serve without a recipe SHALL NOT be tracked against stock. A recipe MUST use only live stock items of the menu item's station.

#### Scenario: Single and double whisky

- **WHEN** admin sets "Johnnie Walker Black, Single" to 40 ml and "Double" to 80 ml of the Johnnie Walker Black stock item
- **THEN** each serve shows its recipe on the menu item form

#### Scenario: Dish with several ingredients

- **WHEN** admin sets "Firfir, Regular" to 2 injera, 10 g berbere and 20 g niter kibbeh
- **THEN** one Firfir uses those three stock items

#### Scenario: Station mismatch

- **WHEN** admin adds a kitchen stock item to the recipe of a bar item
- **THEN** the recipe is not saved and admin is told the stock item belongs to another station

#### Scenario: Archived stock item in a recipe

- **WHEN** admin adds the archived "Hennessy VS" to a recipe
- **THEN** the recipe is not saved and admin is told the stock item is archived

### Requirement: Recipe changes apply forward

A recipe change SHALL apply only to tickets that become ready after the change. Stock already used MUST NOT be recalculated.

#### Scenario: Pour size changed mid-shift

- **WHEN** admin changes a single from 40 ml to 35 ml after ten singles were poured
- **THEN** the ten earlier pours stay at 40 ml each and later pours use 35 ml

### Requirement: Tickets use stock

When a ticket is marked ready, or served at the bar counter in one step, the system SHALL lower each stock item by the recipe amount times the quantity of every tracked serve on the ticket, plus the item's loss percentage, rounded up to a whole base unit per line.

#### Scenario: Pint of draft with line loss

- **WHEN** a bar ticket with one pint of Habesha draft (500 ml, loss 12%) is marked ready
- **THEN** "Habesha draft" falls by 560 ml

#### Scenario: Mixed kitchen ticket

- **WHEN** a kitchen ticket with two Firfir is marked ready
- **THEN** injera falls by 4, berbere by 20 g and niter kibbeh by 40 g

#### Scenario: Untracked serve

- **WHEN** a ticket with a serve that has no recipe is marked ready
- **THEN** no stock changes for that serve

#### Scenario: Counter serve

- **WHEN** a bartender serves a ticket of two singles at the counter in one step
- **THEN** the whisky falls by 80 ml once

### Requirement: Stock used once per ticket

A ticket SHALL use stock at most once, however many times it is marked ready, served or moved between states. A ticket cancelled after it was ready SHALL keep the stock it used.

#### Scenario: Ready then served

- **WHEN** a ticket is marked ready and later served by its owner
- **THEN** stock is lowered only when it was marked ready

#### Scenario: Two devices mark the same ticket ready

- **WHEN** two bartenders mark the same ticket ready at the same time
- **THEN** one succeeds, the other sees "This ticket was already handled", and stock is lowered once

#### Scenario: Bill voided after the drink was ready

- **WHEN** a bill whose Negroni ticket is ready is voided
- **THEN** the ticket is cancelled and the stock it used stays used

### Requirement: Stock never blocks service

A ticket SHALL be marked ready even when the stock it uses would go below zero. The item's amount on hand SHALL then show below zero with a "Count needed" flag until admin records a count or a delivery. Marking a ticket ready SHALL stay within the live-update budget with stock tracking on.

#### Scenario: Bottle not entered as received

- **WHEN** a bartender pours a single with 20 ml of the spirit on hand
- **THEN** the ticket is marked ready, on hand shows −20 ml, and the item shows "Count needed"

#### Scenario: Ready stays fast

- **WHEN** a kitchen ticket with 10 tracked lines is marked ready
- **THEN** using its stock adds under 50 ms to marking it ready

### Requirement: Servings left

For each tracked serve, the menus waiters, bartenders and the cashier use SHALL show how many can still be made from stock on hand, counting the loss percentage. A serve with none left MUST NOT be addable to a round, and a round holding one MUST NOT be sent. The count SHALL update within 3 seconds of a change to its stock.

#### Scenario: Last singles in the bottle

- **WHEN** "Johnnie Walker Black" has 200 ml on hand
- **THEN** "Single" shows "5 left" and "Double" shows "2 left"

#### Scenario: Serve with none left

- **WHEN** a serve shows "None left"
- **THEN** its add button is disabled for waiters and bartenders, and adding it from an old screen is refused

#### Scenario: None left at send

- **WHEN** a waiter's draft holds a double and the last of the bottle is poured before the round is sent
- **THEN** the send is refused and the waiter is told the double is not available any more

#### Scenario: Servings left update live

- **WHEN** a waiter has a bill's menu open and the bartender pours the last double's worth
- **THEN** the waiter's menu shows "None left" for the double within 3 seconds

### Requirement: Automatic sold out

When no serve of a menu item can be made from stock, the system SHALL mark the item sold out for stock and record it in the audit log. An item with any untracked serve SHALL NOT be marked sold out for stock.

#### Scenario: Last pour empties the bottle

- **WHEN** a ticket takes the last of "Campari" and Negroni has no other serve
- **THEN** Negroni is marked sold out, waiters see it as sold out, and the audit log records "Stock ran out: Campari"

#### Scenario: Item with an untracked serve

- **WHEN** "Habesha draft" runs out and its item also has an untracked serve
- **THEN** the item stays available and only its tracked serves show "None left"

### Requirement: Delivery restores availability

When stock is received or counted so that a serve can be made again, an item that was sold out for stock SHALL become available again. An item marked sold out by staff MUST stay sold out until staff mark it available. Changes to an item's serves SHALL be applied within a minute.

#### Scenario: Delivery after an automatic sold out

- **WHEN** admin receives a bottle of Campari while Negroni is sold out for stock
- **THEN** Negroni becomes available again

#### Scenario: Sold out by hand stays sold out

- **WHEN** the bartender marked Negroni sold out by hand and admin then receives Campari
- **THEN** Negroni stays sold out

#### Scenario: New serve on a sold-out item

- **WHEN** admin adds a serve with no recipe to an item that is sold out for stock
- **THEN** the item becomes available within a minute

### Requirement: Stock tracking can be switched off

Stock tracking SHALL follow the venue's `stock` setting, whoever acts. When it is off, the system SHALL hide stock screens and recipes, SHALL NOT change stock when tickets are ready, SHALL NOT show servings left, and SHALL NOT mark items sold out for stock; items sold out for stock SHALL become available within a minute of switching it off.

#### Scenario: Venue opens without stock

- **WHEN** stock tracking is off and a ticket is marked ready
- **THEN** the ticket is ready, no stock entry is recorded, and no stock screen or servings left appear for any role

#### Scenario: Stock tracking switched off

- **WHEN** Negroni is sold out for stock and admin switches stock tracking off
- **THEN** Negroni is available again within a minute, and its stock history is kept
