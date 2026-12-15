# Spec Delta

## Purpose

Defines what Flamingo sells, at what price, whether it can be ordered right now, and whether the bar or the kitchen prepares it.

## ADDED Requirements

### Requirement: Menu item fields
Each menu item SHALL have a name, a category, one or more serves each with a price in ETB greater than zero, an availability flag, and a station that is either bar or kitchen.

#### Scenario: Add a drink
- **WHEN** admin adds "Mojito", category Cocktails, 350 ETB, station bar
- **THEN** the item appears in the menu under Cocktails and its orders go to the bar

#### Scenario: Missing station
- **WHEN** admin saves a new item without a station
- **THEN** the item is not saved and the station field is flagged

### Requirement: Serves
An item SHALL be sold in one or more serves, each with its own name and price, for example a whisky as Single, Double and Bottle. An item with one serve SHALL show only its price. A waiter or bartender adding an item with several serves MUST choose the serve.

#### Scenario: Whisky with three serves
- **WHEN** admin gives "Johnnie Walker Black" the serves Single 250 ETB, Double 480 ETB and Bottle 5,200 ETB
- **THEN** a waiter adding it is asked to choose Single, Double or Bottle, and the round shows the chosen serve and its price

#### Scenario: Item with one serve
- **WHEN** admin adds "Mojito" at 350 ETB without naming a serve
- **THEN** the item has one serve and waiters add it in one tap

### Requirement: Categories
Admin SHALL be able to add, rename and reorder categories, and to place a category inside one top-level category. Menus SHALL list items grouped by category in that order.

#### Scenario: Reorder categories
- **WHEN** admin moves Cocktails above Mains
- **THEN** every menu screen lists Cocktails before Mains

#### Scenario: Sub-category
- **WHEN** admin places Cocktails and Spirits inside "Alcohol drinks"
- **THEN** menus show "Alcohol drinks" with Cocktails and Spirits under it

#### Scenario: Too deep
- **WHEN** admin tries to place a category inside Cocktails, which is already inside "Alcohol drinks"
- **THEN** the change is refused

### Requirement: Price changes
Admin SHALL be able to change the price of an item's serve. A new price SHALL apply only to items sent to the cashier after the change.

#### Scenario: Price changes while a bill is open
- **WHEN** a round with Tibs at 380 ETB is approved and admin then changes Tibs to 400 ETB
- **THEN** that round keeps 380 ETB and later rounds use 400 ETB

### Requirement: Sold out
Admin and cashier SHALL be able to mark any item sold out or available. Kitchen staff SHALL be able to do so for kitchen items and bartenders for bar items. Sold-out items MUST NOT be addable to a bill.

#### Scenario: Kitchen runs out
- **WHEN** kitchen staff marks Kitfo sold out
- **THEN** waiters see Kitfo as sold out and cannot add it

#### Scenario: Bartender and a kitchen item
- **WHEN** a bartender tries to mark Kitfo sold out
- **THEN** the request is refused and Kitfo stays available

### Requirement: Item deletion
Admin SHALL be able to delete an item only if it has never been on a bill. Otherwise the system SHALL offer to hide it from the menu instead.

#### Scenario: Delete an ordered item
- **WHEN** admin tries to delete an item that appears on a past bill
- **THEN** the item is not deleted and admin is offered "Hide from menu"
