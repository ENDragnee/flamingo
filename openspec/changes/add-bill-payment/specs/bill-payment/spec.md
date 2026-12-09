# Spec Delta

## Purpose

Closes a bill: works out what is owed after discounts and comps, takes one or more payments, records tips, and frees the table.

## ADDED Requirements

### Requirement: Payment unlocks when all is served
The system SHALL allow payment on a bill only when it has at least one round and every round is served. Draft, waiting or rejected rounds MUST block payment.

#### Scenario: One ticket still preparing
- **WHEN** a waiter opens payment on a bill with a kitchen ticket still being prepared
- **THEN** payment is disabled with "Payment unlocks once every item is served"

### Requirement: Who can take payment
The bill's owner and the cashier SHALL be able to take payment on a bill.

#### Scenario: Cashier closes a waiter's bill
- **WHEN** the cashier takes payment on table 4's bill
- **THEN** the payment is recorded with the cashier as the taker and the bill's owner unchanged

### Requirement: Payment methods
Each payment SHALL record a method (Cash, Card, Telebirr or CBE Birr), an amount in ETB, the staff member who took it, and the time. Telebirr, CBE Birr and Card payments follow the payment-gateway capability.

#### Scenario: Pay by Telebirr
- **WHEN** a waiter records 690 ETB by Telebirr
- **THEN** the payment shows method Telebirr, 690 ETB, the waiter and the time

### Requirement: Split by item
The system SHALL let staff split a bill into parts by assigning each item to a part. Every item MUST be in exactly one part before payment.

#### Scenario: Item left unassigned
- **WHEN** staff try to take payment on a split where one Mojito is in no part
- **THEN** payment is blocked until the Mojito is assigned

### Requirement: Split evenly
The system SHALL let staff split a bill evenly into 2 to 20 parts. Any santim left over SHALL go to the first part.

#### Scenario: Three ways
- **WHEN** a 1,000 ETB bill is split evenly three ways
- **THEN** the parts are 333.34, 333.33 and 333.33 ETB

### Requirement: Paying parts
Each part SHALL be paid separately, with any method. The bill SHALL close when all its parts are paid.

#### Scenario: Two of three parts paid
- **WHEN** two of three parts are paid
- **THEN** the bill stays open showing one part due

### Requirement: Discounts
Staff SHALL be able to apply a discount as a percentage or a fixed ETB amount to the whole bill or one item, with a reason. A discount MUST NOT make any total negative.

#### Scenario: Discount without reason
- **WHEN** a waiter applies 10% off with no reason
- **THEN** the discount is not applied until a reason is entered

### Requirement: Comps
Staff SHALL be able to mark an item free (comp) with a reason.

#### Scenario: Comp a dessert
- **WHEN** a waiter comps a Tiramisu with reason "Birthday"
- **THEN** the Tiramisu shows 0 ETB with the reason on the bill

### Requirement: Approval above the limit
Admin SHALL set a discount limit in ETB for waiters, bartenders and cashiers. A discount or comp above the limit MUST be approved by admin before it applies.

#### Scenario: Over the limit
- **WHEN** the limit is 200 ETB and a cashier applies a 300 ETB discount
- **THEN** the discount shows "Waiting for admin approval" and the total is unchanged until admin approves

### Requirement: Tips
Each payment SHALL accept an optional tip in ETB. Tips SHALL be credited to the bill's owner and SHALL NOT count as revenue.

#### Scenario: Card payment with tip
- **WHEN** a guest pays 1,200 ETB by Card on a 1,100 ETB bill and staff enter a 100 ETB tip
- **THEN** revenue is 1,100 ETB and the owner's tips grow by 100 ETB

### Requirement: Closing frees the table
When a table bill closes, the table SHALL become free.

#### Scenario: Last part paid
- **WHEN** the last part of table 2's bill is paid
- **THEN** table 2 shows as free on the table board

### Requirement: Void a bill
Admin SHALL be able to void an open bill with no payments, giving a reason. A voided bill frees its table and is excluded from revenue.

#### Scenario: Void after a partial payment
- **WHEN** admin tries to void a bill that has one part paid
- **THEN** the void is refused
