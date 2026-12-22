-- Roles move from the "StaffRole" enum to tables that admin can edit (DEC-0028).
-- Every account keeps its role: the enum's values are the keys of the 7
-- system roles seeded here.

CREATE TABLE "Role" (
    "key" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "RolePermission" (
    "id" UUID NOT NULL,
    "roleKey" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "scope" TEXT,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");
CREATE INDEX "RolePermission_roleKey_idx" ON "RolePermission"("roleKey");
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleKey_fkey"
  FOREIGN KEY ("roleKey") REFERENCES "Role"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- One grant per role, permission and scope. A plain unique index would let
-- the same permission be granted twice without a scope.
ALTER TABLE "RolePermission" ADD CONSTRAINT role_permission_grant
  UNIQUE NULLS NOT DISTINCT ("roleKey", "permission", "scope");

-- The system roles, as in SYSTEM_ROLES in @waldo/capabilities (a test compares
-- them). Admin holds every permission in code, so it has no rows.
INSERT INTO "Role" ("key", "name", "system") VALUES
  ('admin', 'Admin', true),
  ('waiter', 'Waiter', true),
  ('cashier', 'Cashier', true),
  ('kitchen', 'Kitchen', true),
  ('bartender', 'Bartender', true),
  ('front_desk', 'Front desk', true),
  ('housekeeping', 'Housekeeping', true);

INSERT INTO "RolePermission" ("id", "roleKey", "permission", "scope") VALUES
  (gen_random_uuid(), 'waiter', 'service.bill.open', NULL),
  (gen_random_uuid(), 'cashier', 'service.round.approve', NULL),
  (gen_random_uuid(), 'kitchen', 'service.ticket.advance', 'kitchen'),
  (gen_random_uuid(), 'bartender', 'service.ticket.advance', 'bar'),
  (gen_random_uuid(), 'front_desk', 'inn.room.view', NULL),
  (gen_random_uuid(), 'front_desk', 'inn.booking.manage', NULL),
  (gen_random_uuid(), 'housekeeping', 'inn.room.clean', NULL);

ALTER TABLE "User" ALTER COLUMN "role" TYPE TEXT USING "role"::text;
DROP TYPE "StaffRole";
CREATE INDEX "User_role_idx" ON "User"("role");
ALTER TABLE "User" ADD CONSTRAINT "User_role_fkey"
  FOREIGN KEY ("role") REFERENCES "Role"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
