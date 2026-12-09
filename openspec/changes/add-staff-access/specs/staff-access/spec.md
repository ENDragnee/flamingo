# Spec Delta

## Purpose

Controls who can use the Flamingo staff system and what each person may do, based on one role per staff account.

## ADDED Requirements

### Requirement: Staff sign-in
The system SHALL let an active staff member sign in with their email and password, and SHALL reject wrong credentials with a message that does not say which field was wrong.

#### Scenario: Correct credentials
- **WHEN** an active staff member enters their email and correct password
- **THEN** they are signed in and land on the first screen for their role

#### Scenario: Wrong password
- **WHEN** someone enters a known email with a wrong password
- **THEN** sign-in fails with "Email or password is incorrect"

#### Scenario: Deactivated account
- **WHEN** a deactivated staff member enters correct credentials
- **THEN** sign-in fails with the same message as a wrong password

### Requirement: Password storage
The system MUST store passwords only as salted hashes and MUST never show or log a password.

#### Scenario: Admin views staff list
- **WHEN** admin opens the staff list
- **THEN** no password or password hash is shown

### Requirement: Session expiry
The system SHALL end a staff session after 12 hours, or earlier when the staff member signs out.

#### Scenario: Session too old
- **WHEN** a staff member acts more than 12 hours after signing in
- **THEN** they are sent to the sign-in screen and the action is not performed

### Requirement: One role per account
Each staff account SHALL have exactly one role: admin, waiter, cashier, kitchen, bartender, front desk or housekeeping.

#### Scenario: Create account without role
- **WHEN** admin tries to save a new staff account with no role
- **THEN** the account is not created and the role field is flagged

### Requirement: Server-side permission checks
The system MUST check the signed-in staff member's role on the server for every action, and MUST refuse actions the role does not allow, even if the request does not come from the app's screens.

#### Scenario: Waiter calls a cashier action directly
- **WHEN** a waiter's session sends a request to approve a round
- **THEN** the request is refused and nothing changes

### Requirement: Role-based navigation
The system SHALL show each staff member only the screens their role may use.

#### Scenario: Kitchen staff signs in
- **WHEN** a kitchen staff member signs in
- **THEN** they see the kitchen queue and no admin, cashier or front desk screens

### Requirement: Staff management
Admin SHALL be able to add staff (name, email, role), change a staff member's name or role, and deactivate or reactivate an account. Emails MUST be unique.

#### Scenario: Duplicate email
- **WHEN** admin adds a staff member with an email that already exists
- **THEN** the account is not created and admin is told the email is taken

#### Scenario: Admin cannot deactivate themself
- **WHEN** admin views their own row in the staff list
- **THEN** no deactivate action is offered

### Requirement: Deactivation ends access
Deactivating a staff account SHALL end that person's open sessions immediately.

#### Scenario: Waiter deactivated mid-shift
- **WHEN** admin deactivates a waiter who is signed in on a phone
- **THEN** the waiter's next action on that phone sends them to the sign-in screen

### Requirement: Admin password reset
Admin SHALL be able to set a new temporary password for a staff member, who MUST change it at next sign-in.

#### Scenario: Temporary password used
- **WHEN** a staff member signs in with a temporary password
- **THEN** they must choose a new password before reaching any other screen
