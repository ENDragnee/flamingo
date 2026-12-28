-- Sections are soft-removed, like tables (EPIC-02/D8). Past tables,
-- reservations and booking requests point at a section with Restrict, so a
-- section that ever had a table could otherwise never be removed.
ALTER TABLE "Section" ADD COLUMN "removedAt" TIMESTAMPTZ(3);

-- A name is unique among live sections only, so a removed section's name can
-- be used again. citext, so "Lounge" and "lounge" collide.
DROP INDEX "Section_name_key";
CREATE UNIQUE INDEX section_name_live
  ON "Section" (name) WHERE "removedAt" IS NULL;
