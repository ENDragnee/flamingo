-- Table service rules (EPIC-03/D4, D5) and ticket numbers per business day
-- (DEC-0034). Made with `prisma migrate dev --create-only`, then edited: the
-- new columns are filled before they become NOT NULL, and the rules Prisma
-- cannot express are at the end.

-- ── Ticket numbers per business day (DEC-0034) ──────────────────────────
-- A number is unique within its day and station, not for ever.
DROP INDEX "Ticket_station_number_key";

-- Each ticket belongs to its bill's day.
ALTER TABLE "Ticket" ADD COLUMN "businessDayId" UUID;
UPDATE "Ticket" t
   SET "businessDayId" = b."businessDayId"
  FROM "Round" r
  JOIN "Bill" b ON b.id = r."billId"
 WHERE r.id = t."roundId";
ALTER TABLE "Ticket" ALTER COLUMN "businessDayId" SET NOT NULL;

CREATE UNIQUE INDEX "Ticket_businessDayId_station_number_key"
  ON "Ticket"("businessDayId", "station", "number");

ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_businessDayId_fkey"
  FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- The counter is keyed by day and station. Rows counted per station alone
-- name no day, so they go; approval upserts the row it needs:
--   INSERT INTO "TicketCounter" ("businessDayId", station, last)
--   VALUES ($day, $station, 1)
--   ON CONFLICT ("businessDayId", station)
--   DO UPDATE SET last = "TicketCounter".last + 1
--   RETURNING last
DELETE FROM "TicketCounter";
ALTER TABLE "TicketCounter" DROP CONSTRAINT "TicketCounter_pkey",
  ADD COLUMN "businessDayId" UUID NOT NULL,
  ADD CONSTRAINT "TicketCounter_pkey" PRIMARY KEY ("businessDayId", "station");

ALTER TABLE "TicketCounter" ADD CONSTRAINT "TicketCounter_businessDayId_fkey"
  FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── One draft round per bill (EPIC-03/D4) ───────────────────────────────
-- Adding an item appends to the bill's draft or creates it; editing a
-- rejected round back to draft fails here while another draft exists.
CREATE UNIQUE INDEX round_one_draft_per_bill
  ON "Round" ("billId") WHERE status = 'draft';

-- ── No ticket without an approved round (EPIC-03/D5) ────────────────────
-- Approval sets the round to `approved` before it inserts the round's
-- tickets, so its own inserts pass. Anything else that inserts a ticket (or
-- moves one to another round or day) is a bug: the error maps to a 500.
-- The ticket's day must be its bill's, so numbers per day stay honest.
CREATE FUNCTION ticket_needs_approved_round() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  round_status "RoundStatus";
  bill_day UUID;
BEGIN
  SELECT r.status, b."businessDayId" INTO round_status, bill_day
    FROM "Round" r
    JOIN "Bill" b ON b.id = r."billId"
   WHERE r.id = NEW."roundId";

  IF round_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'ticket_needs_approved_round: round % is %, not approved',
      NEW."roundId", COALESCE(round_status::text, 'missing')
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ticket_needs_approved_round';
  END IF;
  IF bill_day IS DISTINCT FROM NEW."businessDayId" THEN
    RAISE EXCEPTION 'ticket_needs_approved_round: a ticket belongs to its bill''s business day'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ticket_needs_approved_round';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ticket_needs_approved_round
  BEFORE INSERT OR UPDATE OF "roundId", "businessDayId" ON "Ticket"
  FOR EACH ROW EXECUTE FUNCTION ticket_needs_approved_round();
