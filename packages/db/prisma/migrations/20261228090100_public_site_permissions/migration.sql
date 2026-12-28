-- The requests permissions epic 8 adds (EPIC-08/D8), granted to the system
-- roles as SYSTEM_ROLES in @waldo/capabilities says (a test compares them).
-- Admin holds every permission in code, so it has no rows; the admin-only
-- `settings.site.manage` has none at all.
INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'front_desk', 'requests.request.view', NULL),
  (gen_random_uuid(), 'front_desk', 'requests.request.handle', NULL)
ON CONFLICT ON CONSTRAINT role_permission_grant DO NOTHING;
