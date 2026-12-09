# Spec Delta

## Purpose

Makes sure Telebirr, CBE Birr and card payments are really received, by confirming them with the payment provider or card terminal, while letting service continue when the provider is down.

## ADDED Requirements

### Requirement: Mobile money push charge
For Telebirr or CBE Birr, staff SHALL enter the guest's phone number, and the system SHALL ask the payment provider to send a charge for the exact amount due to that phone.

#### Scenario: Start a Telebirr charge
- **WHEN** a waiter chooses Telebirr for a 1,100 ETB bill part and enters the guest's phone number
- **THEN** a 1,100 ETB charge request is sent and the screen shows "Waiting for guest to approve"

### Requirement: Paid only when confirmed
A gateway payment SHALL count as paid only after the system has confirmed success with the provider itself. A success message from the guest's or staff member's device MUST NOT be enough.

#### Scenario: Guest shows a success screen
- **WHEN** the guest shows a success screen but the provider has not confirmed the charge
- **THEN** the bill part stays unpaid and still shows "Waiting for guest to approve"

### Requirement: Failed or expired charge
When the provider reports a charge as declined, failed or expired, the system SHALL show the reason, record no payment, and let staff retry or choose another method.

#### Scenario: Guest declines
- **WHEN** the guest declines the push request on their phone
- **THEN** staff see "Declined by guest" and the bill part is still due

### Requirement: One charge at a time
While a charge is waiting for a bill part, the system MUST NOT start another payment for that part. Staff SHALL be able to cancel a waiting charge.

#### Scenario: Double tap
- **WHEN** a waiter presses "Charge" twice on the same bill part
- **THEN** only one charge request is sent

### Requirement: Late confirmation
If the provider confirms a charge after staff cancelled it or paid the part another way, the system SHALL record the payment, flag it as an overpayment, and alert the cashier.

#### Scenario: Paid twice
- **WHEN** a waiting Telebirr charge is cancelled, the part is paid in cash, and Telebirr later confirms
- **THEN** both payments are recorded and the cashier sees an overpayment alert for that bill

### Requirement: Provider reference
Every gateway payment SHALL store the provider's transaction reference, shown on the bill and in reports.

#### Scenario: Look up a payment
- **WHEN** the cashier opens a paid bill that used CBE Birr
- **THEN** the provider's transaction reference is shown next to the payment

### Requirement: Card payments
A Card payment SHALL be recorded only with the POS terminal's approval reference, whether the terminal returns it automatically or staff enter it.

#### Scenario: Card without approval code
- **WHEN** staff choose Card and try to save without an approval reference
- **THEN** the payment is not recorded

### Requirement: Manual fallback
When the provider cannot be reached, staff SHALL be able to record a Telebirr, CBE Birr or Card payment by hand with a reference number and a reason. Such payments SHALL be marked "Manual" and listed for admin review.

#### Scenario: Provider down
- **WHEN** the provider is unreachable and a waiter records a Telebirr payment by hand with reference and reason
- **THEN** the bill part is paid, the payment is marked Manual, and it appears in admin's review list

### Requirement: Folio payments use the gateway
Front desk payments to a room folio by Telebirr, CBE Birr or Card SHALL follow the same confirmation, reference and fallback rules as bill payments.

#### Scenario: Check-out by CBE Birr
- **WHEN** front desk charges a 7,000 ETB folio balance by CBE Birr and the provider confirms
- **THEN** the folio balance becomes zero and the payment shows the provider reference
