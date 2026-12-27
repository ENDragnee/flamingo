-- The inn permissions epic 6 adds (EPIC-06/D22), granted to the system roles
-- as SYSTEM_ROLES in @waldo/capabilities says (a test compares them).
-- `inn.room.view`, `inn.booking.manage` and `inn.room.clean` keep the grants
-- `roles_and_permissions` gave them. Admin holds every permission in code, so
-- it has no rows; the admin-only `inn.room.manage` and `inn.settings.manage`
-- have none at all.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'front_desk', 'inn.room.out-of-order', NULL),
  (gen_random_uuid(), 'front_desk', 'inn.folio.manage', NULL),
  (gen_random_uuid(), 'housekeeping', 'inn.room.out-of-order', NULL),
  (gen_random_uuid(), 'waiter', 'inn.folio.charge', NULL),
  (gen_random_uuid(), 'bartender', 'inn.folio.charge', NULL),
  (gen_random_uuid(), 'cashier', 'inn.folio.charge', NULL)
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
