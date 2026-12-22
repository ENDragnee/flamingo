-- The role the running app connects through (DEC-0018, ARCH-006 §1). It reads
-- and writes every table, except that on the append-only ones it may only read
-- and insert. The triggers from the init migration hold for the owner too;
-- this makes the app's own connection fail on privileges first.
--
-- The role cannot log in. A deployment creates its own login and adds it:
--   CREATE ROLE flamingo_web LOGIN PASSWORD '…' IN ROLE flamingo_app;
--
-- Roles belong to the whole server, not to one database, so this one may
-- exist already. A host whose migration user may not create roles skips this
-- migration with a notice and relies on the triggers alone.
DO $$
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'flamingo_app') THEN
      CREATE ROLE flamingo_app NOLOGIN;
    END IF;
  EXCEPTION
    -- Another database on this server is being migrated at the same moment.
    WHEN duplicate_object OR unique_violation THEN NULL;
    WHEN insufficient_privilege THEN
      RAISE NOTICE 'Role flamingo_app was not created: % may not create roles', current_user;
      RETURN;
  END;

  GRANT USAGE ON SCHEMA public TO flamingo_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO flamingo_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO flamingo_app;

  -- Tables and sequences that later migrations add. A new append-only table
  -- needs its own REVOKE, beside its trigger.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO flamingo_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO flamingo_app;

  REVOKE UPDATE, DELETE ON "AuditEntry", "FolioLine", "StockMovement", "RoomStatusLog"
    FROM flamingo_app;

  -- Prisma's own bookkeeping; absent when the SQL is applied without Prisma.
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON "_prisma_migrations" FROM flamingo_app;
  END IF;
END;
$$;
