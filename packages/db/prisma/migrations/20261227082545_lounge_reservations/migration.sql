-- Lounge reservation rules (EPIC-05/D15). The Prisma part comes from
-- `prisma migrate dev --create-only`; the rules Prisma cannot express follow.
-- `reservation_times`, `reservation_party`, `reservation_place` and
-- `reservation_no_overlap` stay as `init` made them. No reservation is seated
-- or ended before this epic, so existing rows pass the new CHECKs.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'reservation_seated';

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "endedAt" TIMESTAMPTZ(3),
ADD COLUMN     "seatedAt" TIMESTAMPTZ(3),
ADD COLUMN     "seatedById" UUID;

-- CreateIndex
CREATE INDEX "Reservation_sectionId_startsAt_idx" ON "Reservation"("sectionId", "startsAt");

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_seatedById_fkey" FOREIGN KEY ("seatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Rules Prisma cannot express (EPIC-05/D15) ───────────────────────────
-- A seated or completed reservation has its table, its bill and who seated it.
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_seated_shape CHECK (
  status NOT IN ('seated', 'completed') OR (
    "tableId" IS NOT NULL AND "billId" IS NOT NULL AND
    "seatedAt" IS NOT NULL AND "seatedById" IS NOT NULL
  )
);

-- An ended reservation says when, and only an ended one.
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_ended_at CHECK (
  ("endedAt" IS NOT NULL) = (status IN ('completed', 'cancelled', 'no_show'))
);

-- A window is 30 minutes to 12 hours.
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_length CHECK (
  "endsAt" - "startsAt" BETWEEN interval '30 minutes' AND interval '12 hours'
);

ALTER TABLE "Reservation" ADD CONSTRAINT reservation_guest_name CHECK (
  btrim("guestName") <> ''
);

-- The Reservations list and the table board read live reservations by start.
CREATE INDEX reservation_live_by_start
  ON "Reservation" ("startsAt") WHERE status IN ('booked', 'seated');

-- The default length is in range (EPIC-05/D4).
ALTER TABLE "VenueSettings" ADD CONSTRAINT venue_settings_reservation_minutes CHECK (
  "reservationDefaultMinutes" BETWEEN 30 AND 720
);
