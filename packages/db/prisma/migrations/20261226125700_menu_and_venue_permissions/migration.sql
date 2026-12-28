-- The menu and venue permissions epic 2 checks (EPIC-02/D1), granted to the
-- system roles as SYSTEM_ROLES in @waldo/capabilities says (a test compares
-- them). Admin holds every permission in code, so it has no rows; so do
-- `menu.item.manage`, `venue.table.manage` and `venue.table.assign`, which
-- only admin holds.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'waiter', 'menu.item.view', NULL),
  (gen_random_uuid(), 'cashier', 'menu.item.view', NULL),
  (gen_random_uuid(), 'cashier', 'menu.item.mark-sold-out', 'bar'),
  (gen_random_uuid(), 'cashier', 'menu.item.mark-sold-out', 'kitchen'),
  (gen_random_uuid(), 'kitchen', 'menu.item.view', NULL),
  (gen_random_uuid(), 'kitchen', 'menu.item.mark-sold-out', 'kitchen'),
  (gen_random_uuid(), 'bartender', 'menu.item.view', NULL),
  (gen_random_uuid(), 'bartender', 'menu.item.mark-sold-out', 'bar')
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
