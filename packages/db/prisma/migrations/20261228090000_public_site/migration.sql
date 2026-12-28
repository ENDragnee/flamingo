-- The public site and the requests queue (EPIC-08/D21). The Prisma part comes
-- from `prisma migrate dev --create-only`; the rules Prisma cannot express
-- follow. `booking_request_shape`, `booking_request_decline_reason`, the
-- unique `bookingId` and `reservationId`, the foreign keys and the two
-- indexes stay as `init` made them. No `BookingRequest` exists outside tests
-- before this epic, and the new `VenueSettings` columns are nullable, so
-- existing rows pass the new CHECKs.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'booking_request';

-- AlterTable
ALTER TABLE "VenueSettings" ADD COLUMN     "siteAddress" TEXT,
ADD COLUMN     "siteHeadline" TEXT,
ADD COLUMN     "siteHours" TEXT,
ADD COLUMN     "siteMapUrl" TEXT,
ADD COLUMN     "sitePhone" TEXT;

-- CreateIndex
CREATE INDEX "BookingRequest_status_decidedAt_idx" ON "BookingRequest"("status", "decidedAt");

-- ── Rules Prisma cannot express (EPIC-08/D21) ───────────────────────────
-- The site facts admin edits (D17): their lengths, and a map link that is
-- `https://`.
ALTER TABLE "VenueSettings" ADD CONSTRAINT venue_settings_site_texts CHECK (
  ("siteHeadline" IS NULL OR char_length("siteHeadline") <= 120) AND
  ("siteAddress" IS NULL OR char_length("siteAddress") <= 300) AND
  ("siteHours" IS NULL OR char_length("siteHours") <= 300) AND
  ("sitePhone" IS NULL OR char_length("sitePhone") <= 40) AND
  ("siteMapUrl" IS NULL OR (char_length("siteMapUrl") <= 500 AND "siteMapUrl" LIKE 'https://%'))
);

-- A sane per-phone limit (D5).
ALTER TABLE "VenueSettings" ADD CONSTRAINT venue_settings_requests_per_phone CHECK (
  "publicRequestsPerPhoneDay" BETWEEN 1 AND 50
);

-- A stored phone is normalised: `+` and 8 to 15 digits (D4).
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_phone CHECK (
  phone ~ '^\+[0-9]{8,15}$'
);

-- Texts and sizes (D4): a trimmed name of 1 to 100 characters, a note of at
-- most 500, a party of 1 to 20 for a room (`booking_guests`'s range) and 1 to
-- 100 for the lounge, and at most 60 nights (`booking_length`'s).
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_guest_name CHECK (
  "guestName" = btrim("guestName") AND char_length("guestName") BETWEEN 1 AND 100
);
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_note CHECK (
  note IS NULL OR char_length(note) <= 500
);
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_party CHECK (
  (kind = 'room' AND "partySize" BETWEEN 1 AND 20) OR
  (kind = 'lounge' AND "partySize" BETWEEN 1 AND 100)
);
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_length CHECK (
  kind <> 'room' OR "checkOutDate" - "checkInDate" <= 60
);

-- A kind has only its own fields: a room request no start or section, a
-- lounge one no dates or room type.
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_kind_fields CHECK (
  (kind = 'room' AND "startsAt" IS NULL AND "sectionId" IS NULL) OR
  (kind = 'lounge' AND "checkInDate" IS NULL AND "checkOutDate" IS NULL AND "roomTypeId" IS NULL)
);

-- A decision says when (D2): only an open request has no `decidedAt`, and an
-- open request has no reason and no link.
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_decided CHECK (
  ((status = 'open') = ("decidedAt" IS NULL)) AND
  (status <> 'open' OR ("declineReason" IS NULL AND "bookingId" IS NULL AND "reservationId" IS NULL))
);

-- A confirmed request is linked to one record of its own kind (D11, D12); a
-- declined one to none.
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_link CHECK (
  (status <> 'confirmed' OR kind <> 'room' OR ("bookingId" IS NOT NULL AND "reservationId" IS NULL)) AND
  (status <> 'confirmed' OR kind <> 'lounge' OR ("reservationId" IS NOT NULL AND "bookingId" IS NULL)) AND
  (status <> 'declined' OR ("bookingId" IS NULL AND "reservationId" IS NULL))
);
