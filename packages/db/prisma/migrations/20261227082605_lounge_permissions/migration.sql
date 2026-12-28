-- The lounge reservation permissions epic 5 checks (EPIC-05/D12), granted to
-- the system roles as SYSTEM_ROLES in @waldo/capabilities says (a test
-- compares them). Admin holds every permission in code, so it has no rows;
-- the admin-only `lounge.settings.manage` has none at all.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'waiter', 'lounge.reservation.view', NULL),
  (gen_random_uuid(), 'waiter', 'lounge.reservation.book', NULL),
  (gen_random_uuid(), 'waiter', 'lounge.reservation.seat', NULL),
  (gen_random_uuid(), 'front_desk', 'lounge.reservation.view', NULL),
  (gen_random_uuid(), 'front_desk', 'lounge.reservation.book', NULL),
  (gen_random_uuid(), 'front_desk', 'lounge.reservation.seat', NULL),
  (gen_random_uuid(), 'front_desk', 'lounge.reservation.contact', NULL)
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
