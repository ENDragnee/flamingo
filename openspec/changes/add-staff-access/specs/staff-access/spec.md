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
Each staff account SHALL have exactly one role: one of the system roles (admin, waiter, cashier, kitchen, bartender, front desk, housekeeping) or a role admin has created.

#### Scenario: Create account without role
- **WHEN** admin tries to save a new staff account with no role
- **THEN** the account is not created and the role field is flagged

### Requirement: Server-side permission checks
The system MUST check on the server, for every action, that the signed-in staff member's role grants the permission, that its module is switched on and that no rule refuses it, and MUST refuse the action otherwise, even if the request does not come from the app's screens. Every refusal MUST be written to the audit log.

#### Scenario: Waiter calls a cashier action directly
- **WHEN** a waiter's session sends a request to approve a round
- **THEN** the request is refused and nothing changes

### Requirement: Role management
Admin SHALL be able to create a role, choose its permissions (grouped by module, with a scope where a permission has one), edit it and delete it. Every change MUST be written to the audit log and SHALL apply from each affected staff member's next request.

#### Scenario: Permission removed from a role
- **WHEN** admin removes the cashier role's permission to approve rounds
- **THEN** a cashier's next approval request is refused and the cashier screen is no longer shown

#### Scenario: Delete a role that is in use
- **WHEN** admin tries to delete a custom role that a staff account holds
- **THEN** the role is not deleted

### Requirement: System roles
The system SHALL keep the 7 system roles. They MUST NOT be deleted, and the admin role MUST hold every permission and MUST NOT be edited.

#### Scenario: Edit the admin role
- **WHEN** admin tries to remove a permission from the admin role
- **THEN** the change is refused

### Requirement: Admin cannot be locked out
The system MUST refuse to deactivate the last active admin or to move them to another role, and MUST refuse a staff member's attempt to deactivate their own account.

#### Scenario: Last admin demoted
- **WHEN** the only active admin is changed to the waiter role
- **THEN** the change is refused and the account stays admin

### Requirement: Module switches
Modules other than the required ones (staff, settings, menu, venue, service, billing) SHALL be switched on and off through their feature flags. While a module is off its screens MUST be hidden and its actions refused for everyone, admin included.

#### Scenario: Stock switched off
- **WHEN** the stock flag is off and admin opens the stock receiving screen
- **THEN** the screen is not shown and a direct request to receive stock is refused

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
