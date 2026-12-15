# Spec Delta

## Purpose

Ties the menu to stock: each serve says what it uses, the bar and the kitchen use stock as they prepare tickets, and an item that can no longer be made comes off the menu by itself.

## ADDED Requirements

### Requirement: Recipes per serve
Admin SHALL be able to set, for each serve of a menu item, the stock items and amounts one serve uses. A serve without a recipe SHALL NOT be tracked against stock.

#### Scenario: Single and double whisky
- **WHEN** admin sets "Johnnie Walker Black, Single" to 40 ml and "Double" to 80 ml of the Johnnie Walker Black stock item
- **THEN** each serve shows its recipe on the menu item form

#### Scenario: Dish with several ingredients
- **WHEN** admin sets "Firfir, Regular" to 2 injera, 10 g berbere and 20 g niter kibbeh
- **THEN** one Firfir uses those three stock items

#### Scenario: Station mismatch
- **WHEN** admin adds a kitchen stock item to the recipe of a bar item
- **THEN** the recipe is not saved and admin is told the stock item belongs to another station

### Requirement: Recipe changes apply forward
A recipe change SHALL apply only to tickets that become ready after the change. Stock already used MUST NOT be recalculated.

#### Scenario: Pour size changed mid-shift
- **WHEN** admin changes a single from 40 ml to 35 ml after ten singles were poured
- **THEN** the ten earlier pours stay at 40 ml each and later pours use 35 ml

### Requirement: Tickets use stock
When a ticket is marked ready, or served at the bar counter in one step, the system SHALL lower each stock item by the recipe amount times the quantity of every tracked serve on the ticket, plus the item's loss percentage.

#### Scenario: Pint of draft with line loss
- **WHEN** a bar ticket with one pint of Habesha draft (500 ml, loss 12%) is marked ready
- **THEN** "Habesha draft" falls by 560 ml

#### Scenario: Mixed kitchen ticket
- **WHEN** a kitchen ticket with two Firfir is marked ready
- **THEN** injera falls by 4, berbere by 20 g and niter kibbeh by 40 g

#### Scenario: Untracked serve
- **WHEN** a ticket with a serve that has no recipe is marked ready
- **THEN** no stock changes for that serve

### Requirement: Stock used once per ticket
A ticket SHALL use stock at most once, however many times it is marked ready, served or moved between states.

#### Scenario: Ready then served
- **WHEN** a ticket is marked ready and later served by its owner
- **THEN** stock is lowered only when it was marked ready

#### Scenario: Two devices mark the same ticket ready
- **WHEN** two bartenders mark the same ticket ready at the same time
- **THEN** one succeeds, the other sees "This record was already handled", and stock is lowered once

### Requirement: Stock never blocks service
A ticket SHALL be marked ready even when the stock it uses would go below zero. The item's amount on hand SHALL then show below zero with a "Count needed" flag until admin records a count or a delivery.

#### Scenario: Bottle not entered as received
- **WHEN** a bartender pours a single with 20 ml of the spirit on hand
- **THEN** the ticket is marked ready, on hand shows −20 ml, and the item shows "Count needed"

### Requirement: Servings left
For each tracked serve, the menus waiters and bartenders use SHALL show how many can still be made from stock on hand, counting the loss percentage. A serve with none left MUST NOT be addable to a round.

#### Scenario: Last singles in the bottle
- **WHEN** "Johnnie Walker Black" has 200 ml on hand
- **THEN** "Single" shows "5 left" and "Double" shows "2 left"

#### Scenario: Serve with none left
- **WHEN** a serve shows "none left"
- **THEN** its add button is disabled for waiters and bartenders

### Requirement: Automatic sold out
When no serve of a menu item can be made from stock, the system SHALL mark the item sold out for stock. An item with any untracked serve SHALL NOT be marked sold out for stock.

#### Scenario: Last pour empties the bottle
- **WHEN** a ticket takes the last of "Campari" and Negroni has no other serve
- **THEN** Negroni is marked sold out, waiters see it as sold out, and the audit log records "Negroni ran out at the bar"

### Requirement: Delivery restores availability
When stock is received or counted so that a serve can be made again, an item that was sold out for stock SHALL become available again. An item marked sold out by staff MUST stay sold out until staff mark it available.

#### Scenario: Delivery after an automatic sold out
- **WHEN** admin receives a bottle of Campari while Negroni is sold out for stock
- **THEN** Negroni becomes available again

#### Scenario: Sold out by hand stays sold out
- **WHEN** the bartender marked Negroni sold out by hand and admin then receives Campari
- **THEN** Negroni stays sold out

### Requirement: Stock tracking can be switched off
When stock tracking is switched off for the venue, the system SHALL hide stock screens and recipes, SHALL NOT change stock when tickets are ready, and SHALL NOT mark items sold out for stock.

#### Scenario: Venue opens without stock
- **WHEN** stock tracking is off and a ticket is marked ready
- **THEN** the ticket is ready, no stock entry is recorded, and no stock menu appears for any role
