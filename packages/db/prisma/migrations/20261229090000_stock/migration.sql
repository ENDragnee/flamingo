-- Bar and kitchen stock (EPIC-09/D21). The Prisma part matches
-- `prisma migrate dev --create-only`; the rules Prisma cannot express
-- follow. `StockItem`, `StockMovement` and `ServeComponent` come from `init`,
-- with `stock_movement_reason`, `serve_component_positive` and the
-- append-only trigger. No stock row exists outside tests before this epic,
-- and the new columns are nullable, so existing rows pass the new CHECKs.

-- AlterTable
ALTER TABLE "StockItem" ADD COLUMN     "category" TEXT,
ADD COLUMN     "countedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "StockMovement_businessDayId_stockItemId_idx" ON "StockMovement"("businessDayId", "stockItemId");

-- ── Rules Prisma cannot express (EPIC-09/D21) ───────────────────────────
-- A ticket uses each stock item once (D2): the backstop for a path that
-- skips the ticket's own conditional update.
CREATE UNIQUE INDEX stock_movement_consume_once
  ON "StockMovement" ("ticketId", "stockItemId")
  WHERE kind = 'consume';

-- A movement's sign: receipts and reversals add, use and waste take away,
-- a count's correction is never zero.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_sign CHECK (
  (kind IN ('receive', 'reverse') AND quantity > 0) OR
  (kind IN ('consume', 'waste') AND quantity < 0) OR
  (kind = 'count_adjust' AND quantity <> 0)
);

-- A ticket only on the rows a ticket makes.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_ticket CHECK (
  ("ticketId" IS NOT NULL) = (kind IN ('consume', 'reverse'))
);

-- A reason, when there is one, is trimmed and 1 to 200 characters.
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reason_length CHECK (
  reason IS NULL OR (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 200)
);

-- An item's name and category (D12).
ALTER TABLE "StockItem" ADD CONSTRAINT stock_item_texts CHECK (
  name = btrim(name) AND char_length(name) BETWEEN 1 AND 80 AND
  (category IS NULL OR (category = btrim(category) AND char_length(category) BETWEEN 1 AND 40))
);

-- A pack's size and name come together.
ALTER TABLE "StockItem" ADD CONSTRAINT stock_item_pack CHECK (
  ("packSize" IS NULL AND "packLabel" IS NULL) OR
  ("packSize" IS NOT NULL AND "packLabel" IS NOT NULL AND "packSize" > 0 AND
   "packLabel" = btrim("packLabel") AND char_length("packLabel") BETWEEN 1 AND 30)
);

-- Sane levels: a low-stock level of 0 or more, a loss of 0 to 50%.
ALTER TABLE "StockItem" ADD CONSTRAINT stock_item_levels CHECK (
  "lowAt" >= 0 AND "lossBp" BETWEEN 0 AND 5000
);

-- A recipe amount of at most 100,000 base units (D9).
ALTER TABLE "ServeComponent" ADD CONSTRAINT serve_component_max CHECK (quantity <= 100000);
