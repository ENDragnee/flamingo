# Spec Delta

## Purpose

Shows guests what Flamingo is and what it serves, and gives seated guests a way to call a waiter, all without signing in.

## ADDED Requirements

### Requirement: Home page
The public home page SHALL present the bar, the lounge and the rooms, with location, opening hours, a phone number, and links to request a room or a lounge table.

#### Scenario: Visitor opens the site
- **WHEN** a visitor opens the Flamingo home page
- **THEN** they see the bar, lounge and rooms sections, the phone number and the request links

#### Scenario: Room rates on the home page
- **WHEN** the Standard room type costs 2,400 ETB a night
- **THEN** the rooms section shows the Standard room from 2,400 ETB a night

#### Scenario: Details not filled in yet
- **WHEN** admin has not yet entered Flamingo's phone number
- **THEN** the home page shows no empty phone line

### Requirement: Site details
Admin SHALL be able to edit the site's headline, address, map link, opening hours and phone number, and the public pages SHALL show a change on the next page load.

#### Scenario: Admin changes the opening hours
- **WHEN** admin changes the opening hours and saves
- **THEN** the home page shows the new hours on the next page load

#### Scenario: Front desk edits the site
- **WHEN** a front desk member tries to change the site details
- **THEN** it is refused

### Requirement: Live public menu
The public menu SHALL list menu items grouped by category with prices in ETB, matching the live menu. Sold-out items SHALL be shown as sold out and hidden items SHALL NOT be shown.

#### Scenario: Item sold out
- **WHEN** kitchen marks Kitfo sold out
- **THEN** the public menu shows Kitfo as sold out on the next page load

#### Scenario: Hidden item
- **WHEN** admin hides an item from the menu
- **THEN** the public menu no longer lists it on the next page load

#### Scenario: Price change
- **WHEN** admin changes the price of a serve
- **THEN** the public menu shows the new price on the next page load

### Requirement: Table QR codes
Each table SHALL have a QR code whose link contains a code unique to that table that cannot be guessed from the table label. Admin SHALL be able to print a table's QR code and replace its code, which stops the old QR from working.

#### Scenario: Old QR after replacement
- **WHEN** admin replaces table 7's code and a guest scans the old printed QR
- **THEN** the page shows the menu but no call button and says the code is out of date

#### Scenario: Code not from the label
- **WHEN** two tables are created with labels that differ by one character
- **THEN** their codes share nothing that follows from the labels

#### Scenario: Print a table's QR code
- **WHEN** admin prints the QR codes of every table
- **THEN** each printed code carries its table's label and opens that table's page when scanned

#### Scenario: Waiter replaces a code
- **WHEN** a waiter tries to replace a table's code
- **THEN** it is refused and the code is unchanged

### Requirement: Table page
Scanning a table's QR code SHALL open the live menu with a "Call waiter" button for that table.

#### Scenario: Guest calls from the QR page
- **WHEN** a guest scans table 7's QR code and presses "Call waiter"
- **THEN** the guest sees "A waiter is on the way" and a call from table 7 reaches waiters

#### Scenario: Guest presses twice
- **WHEN** a guest presses "Call waiter" again while the first call is still open
- **THEN** they see "A waiter is on the way" and waiters still have one call from that table

#### Scenario: Removed table
- **WHEN** a guest scans the QR code of a table admin has removed
- **THEN** the page shows the menu but no call button and says the code is out of date

### Requirement: No table picking on the public site
The public site MUST NOT let a guest call a waiter for a table they did not reach by that table's QR code.

#### Scenario: Plain menu page
- **WHEN** a visitor opens the public menu without a table QR code
- **THEN** no call button is shown

#### Scenario: Call with a made-up code
- **WHEN** someone sends a call for a code that is not a live table's
- **THEN** it is refused and no call reaches waiters

### Requirement: No staff data in public
Public pages MUST NOT show staff names, bills, guests or any data that needs a sign-in.

#### Scenario: Public menu page
- **WHEN** a visitor views the public menu
- **THEN** no staff, bill, guest or room-occupancy information is shown

#### Scenario: Table page shows no staff data
- **WHEN** a guest opens table 7's page while table 7 has an open bill and an assigned waiter
- **THEN** the page shows neither the bill nor the waiter's name

### Requirement: Staff sign-in link
The public site SHALL link to the staff sign-in page.

#### Scenario: Staff arrives at work
- **WHEN** a staff member opens the public site
- **THEN** they can reach the staff sign-in page in one click
