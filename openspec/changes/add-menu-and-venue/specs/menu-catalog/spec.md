# Spec Delta

## Purpose

Defines what Flamingo sells, at what price, whether it can be ordered right now, and whether the bar or the kitchen prepares it.

## ADDED Requirements

### Requirement: Menu item fields
Each menu item SHALL have a name, a category, a price in ETB greater than zero, an availability flag, and a station that is either bar or kitchen.

#### Scenario: Add a drink
- **WHEN** admin adds "Mojito", category Cocktails, 350 ETB, station bar
- **THEN** the item appears in the menu under Cocktails and its orders go to the bar

#### Scenario: Missing station
- **WHEN** admin saves a new item without a station
- **THEN** the item is not saved and the station field is flagged

### Requirement: Categories
Admin SHALL be able to add, rename and reorder categories. Menus SHALL list items grouped by category in that order.

#### Scenario: Reorder categories
- **WHEN** admin moves Cocktails above Mains
- **THEN** every menu screen lists Cocktails before Mains

### Requirement: Price changes
Admin SHALL be able to change an item's price. A new price SHALL apply only to items added to bills after the change.

#### Scenario: Price changes while a bill is open
- **WHEN** a round with Tibs at 380 ETB is approved and admin then changes Tibs to 400 ETB
- **THEN** that round keeps 380 ETB and later rounds use 400 ETB

### Requirement: Sold out
Admin, cashier, kitchen and bartender SHALL be able to mark an item sold out or available. Sold-out items MUST NOT be addable to a bill.

#### Scenario: Kitchen runs out
- **WHEN** kitchen staff marks Kitfo sold out
- **THEN** waiters see Kitfo as sold out and cannot add it

### Requirement: Item deletion
Admin SHALL be able to delete an item only if it has never been on a bill. Otherwise the system SHALL offer to hide it from the menu instead.

#### Scenario: Delete an ordered item
- **WHEN** admin tries to delete an item that appears on a past bill
- **THEN** the item is not deleted and admin is offered "Hide from menu"
