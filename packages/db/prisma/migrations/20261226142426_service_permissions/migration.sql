-- The table service permissions epic 3 checks (EPIC-03/D1), granted to the
-- system roles as SYSTEM_ROLES in @waldo/capabilities says (a test compares
-- them). Admin holds every permission in code, so it has no rows.
-- `service.bill.open`, `service.round.approve` and `service.ticket.advance`
-- were granted by `roles_and_permissions`.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'waiter', 'service.bill.open-tab', NULL),
  (gen_random_uuid(), 'waiter', 'service.round.send', NULL),
  (gen_random_uuid(), 'waiter', 'service.ticket.serve', NULL),
  (gen_random_uuid(), 'waiter', 'service.call.attend', NULL),
  (gen_random_uuid(), 'bartender', 'service.bill.open-tab', NULL),
  (gen_random_uuid(), 'bartender', 'service.round.send', NULL),
  (gen_random_uuid(), 'bartender', 'service.ticket.serve', NULL),
  (gen_random_uuid(), 'cashier', 'settings.day.open', NULL)
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
