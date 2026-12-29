-- The stock permissions epic 9 adds (EPIC-09/D10), granted to the system
-- roles as SYSTEM_ROLES in @waldo/capabilities says (a test compares them).
-- Admin holds every permission in code, so it has no rows; the admin-only
-- `stock.delivery.receive`, `stock.count.record`, `stock.item.manage` and
-- `stock.recipe.manage` have none at all.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'bartender', 'stock.item.view', 'bar'),
  (gen_random_uuid(), 'bartender', 'stock.waste.record', 'bar'),
  (gen_random_uuid(), 'kitchen', 'stock.item.view', 'kitchen'),
  (gen_random_uuid(), 'kitchen', 'stock.waste.record', 'kitchen')
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
