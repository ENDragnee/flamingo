-- The bill payment permissions epic 4 checks (EPIC-04/D1), granted to the
-- system roles as SYSTEM_ROLES in @waldo/capabilities says (a test compares
-- them). Admin holds every permission in code, so it has no rows; the
-- admin-only ones (`billing.adjustment.approve`, `billing.bill.void`,
-- `billing.payment.review`, `settings.payments.manage`) have none at all.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'waiter', 'billing.payment.take', NULL),
  (gen_random_uuid(), 'waiter', 'billing.adjustment.apply', NULL),
  (gen_random_uuid(), 'bartender', 'billing.payment.take', NULL),
  (gen_random_uuid(), 'bartender', 'billing.adjustment.apply', NULL),
  (gen_random_uuid(), 'cashier', 'billing.payment.take-any', NULL),
  (gen_random_uuid(), 'cashier', 'billing.adjustment.apply', NULL),
  (gen_random_uuid(), 'cashier', 'settings.day.close', NULL)
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
