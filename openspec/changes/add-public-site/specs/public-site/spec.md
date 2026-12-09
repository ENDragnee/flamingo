# Spec Delta

## Purpose

Shows guests what Flamingo is and what it serves, and gives seated guests a way to call a waiter, all without signing in.

## ADDED Requirements

### Requirement: Home page
The public home page SHALL present the bar, the lounge and the rooms, with location, opening hours, a phone number, and links to request a room or a lounge table.

#### Scenario: Visitor opens the site
- **WHEN** a visitor opens the Flamingo home page
- **THEN** they see the bar, lounge and rooms sections, the phone number and the request links

### Requirement: Live public menu
The public menu SHALL list menu items grouped by category with prices in ETB, matching the live menu. Sold-out items SHALL be shown as sold out and hidden items SHALL NOT be shown.

#### Scenario: Item sold out
- **WHEN** kitchen marks Kitfo sold out
- **THEN** the public menu shows Kitfo as sold out on the next page load

### Requirement: Table QR codes
Each table SHALL have a QR code whose link contains a code unique to that table that cannot be guessed from the table label. Admin SHALL be able to print a table's QR code and replace its code, which stops the old QR from working.

#### Scenario: Old QR after replacement
- **WHEN** admin replaces table 7's code and a guest scans the old printed QR
- **THEN** the page shows the menu but no call button and says the code is out of date

### Requirement: Table page
Scanning a table's QR code SHALL open the live menu with a "Call waiter" button for that table.

#### Scenario: Guest calls from the QR page
- **WHEN** a guest scans table 7's QR code and presses "Call waiter"
- **THEN** the guest sees "A waiter is on the way" and a call from table 7 reaches waiters

### Requirement: No table picking on the public site
The public site MUST NOT let a guest call a waiter for a table they did not reach by that table's QR code.

#### Scenario: Plain menu page
- **WHEN** a visitor opens the public menu without a table QR code
- **THEN** no call button is shown

### Requirement: No staff data in public
Public pages MUST NOT show staff names, bills, guests or any data that needs a sign-in.

#### Scenario: Public menu page
- **WHEN** a visitor views the public menu
- **THEN** no staff, bill, guest or room-occupancy information is shown

### Requirement: Staff sign-in link
The public site SHALL link to the staff sign-in page.

#### Scenario: Staff arrives at work
- **WHEN** a staff member opens the public site
- **THEN** they can reach the staff sign-in page in one click
