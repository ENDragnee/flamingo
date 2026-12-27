-- Inn stays (EPIC-06/D25). The Prisma part comes from
-- `prisma migrate dev --create-only`; the rules Prisma cannot express follow.
-- `room_number_live`, `room_type_rate`, `room_ooo_note`, `booking_dates`,
-- `booking_room_no_overlap`, `folio_line_shape`, the unique
-- `(folioId, nightDate)` and the append-only triggers stay as `init` made
-- them. No room, booking or folio exists outside tests before this epic, so
-- existing rows pass the new CHECKs.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'room_ready_for_arrival';

-- DropIndex
DROP INDEX "FolioLine_paymentId_key";

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "checkedInById" UUID,
ADD COLUMN     "checkedOutById" UUID,
ADD COLUMN     "endedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "FolioLine" ALTER COLUMN "postedById" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Booking_roomId_checkInDate_idx" ON "Booking"("roomId", "checkInDate");

-- CreateIndex
CREATE UNIQUE INDEX "FolioLine_folioId_paymentId_key" ON "FolioLine"("folioId", "paymentId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_checkedOutById_fkey" FOREIGN KEY ("checkedOutById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Rules Prisma cannot express (EPIC-06/D25) ───────────────────────────
-- A stay has its room and who checked it in; a checked-out one who checked
-- it out. A booking not yet checked in has no check-in time.
ALTER TABLE "Booking" ADD CONSTRAINT booking_stay_shape CHECK (
  (status NOT IN ('checked_in', 'checked_out') OR (
    "roomId" IS NOT NULL AND "checkedInAt" IS NOT NULL AND "checkedInById" IS NOT NULL
  )) AND
  (status <> 'checked_out' OR ("checkedOutAt" IS NOT NULL AND "checkedOutById" IS NOT NULL)) AND
  (status NOT IN ('booked', 'cancelled', 'no_show') OR "checkedInAt" IS NULL)
);

-- A cancelled or no-show booking says when it ended, and only those do.
ALTER TABLE "Booking" ADD CONSTRAINT booking_ended_at CHECK (
  ("endedAt" IS NOT NULL) = (status IN ('cancelled', 'no_show'))
);

ALTER TABLE "Booking" ADD CONSTRAINT booking_guests CHECK (guests BETWEEN 1 AND 20);
-- At most 60 nights (EPIC-06/D8); `date - date` is a number of days.
ALTER TABLE "Booking" ADD CONSTRAINT booking_length CHECK (
  "checkOutDate" - "checkInDate" <= 60
);

-- A closed folio says when, and only a closed one.
ALTER TABLE "Folio" ADD CONSTRAINT folio_closed_at CHECK (
  ("closedAt" IS NOT NULL) = (status = 'closed')
);

-- Only the night-audit job's nights have no poster (EPIC-06/D12).
ALTER TABLE "FolioLine" ADD CONSTRAINT folio_line_poster CHECK (
  "postedById" IS NOT NULL OR kind = 'night'
);

-- A payment line's payment is on one folio only. A room charge may be on two
-- folios when it is moved to the right room (EPIC-06/D18), never twice on one
-- ("FolioLine_folioId_paymentId_key" above).
CREATE UNIQUE INDEX folio_line_payment_once
  ON "FolioLine" ("paymentId") WHERE kind = 'payment';

-- Texts are not blank.
ALTER TABLE "Guest" ADD CONSTRAINT guest_names CHECK (
  btrim("fullName") <> '' AND btrim(surname) <> ''
);
ALTER TABLE "Guest" ADD CONSTRAINT guest_id_document CHECK (
  ("idDocumentType" IS NULL AND "idNumber" IS NULL) OR
  ("idDocumentType" IS NOT NULL AND "idNumber" IS NOT NULL AND btrim("idNumber") <> '')
);
ALTER TABLE "RoomType" ADD CONSTRAINT room_type_name CHECK (btrim(name) <> '');
-- A room number is 1 to 10 characters with no surrounding spaces (EPIC-06/D5).
ALTER TABLE "Room" ADD CONSTRAINT room_number_shape CHECK (
  number = btrim(number) AND length(number) BETWEEN 1 AND 10
);
ALTER TABLE "FolioLine" ADD CONSTRAINT folio_line_description CHECK (btrim(description) <> '');

-- A status change changes something.
ALTER TABLE "RoomStatusLog" ADD CONSTRAINT room_status_log_change CHECK ("from" <> "to");

-- The check-in and check-out times are "HH:MM" (EPIC-06/D3, D6).
ALTER TABLE "VenueSettings" ADD CONSTRAINT venue_settings_inn_times CHECK (
  "checkInTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
  "checkOutTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
);

-- The board, the lists and the counts read live bookings by their dates (EPIC-06/D7, D21).
CREATE INDEX booking_live_by_dates
  ON "Booking" ("checkInDate", "checkOutDate") WHERE status IN ('booked', 'checked_in');
