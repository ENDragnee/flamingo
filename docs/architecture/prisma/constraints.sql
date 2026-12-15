-- Constraints Prisma's schema language cannot express. They go, by hand, at
-- the end of the first migration that creates each table
-- (`prisma migrate dev --create-only`, then append). Tests in
-- packages/db/tests/constraints.test.ts exercise every one of them.
--
-- Prisma keeps model and field names as identifiers, so they are quoted.

-- ── Settings ─────────────────────────────────────────────────────────────
ALTER TABLE "VenueSettings"
  ADD CONSTRAINT venue_settings_singleton CHECK (id = 1);

-- ── Business day ─────────────────────────────────────────────────────────
-- At most one open business day.
CREATE UNIQUE INDEX business_day_one_open
  ON "BusinessDay" ((true)) WHERE status = 'open';

ALTER TABLE "BusinessDay"
  ADD CONSTRAINT business_day_note_on_difference
  CHECK (status = 'open' OR "cashDifference" = 0 OR "closeNote" IS NOT NULL);

-- ── Menu ─────────────────────────────────────────────────────────────────
ALTER TABLE "MenuServe" ADD CONSTRAINT menu_serve_price_positive CHECK (price > 0);
ALTER TABLE "ServeComponent" ADD CONSTRAINT serve_component_positive CHECK (quantity > 0);

-- ── Venue ────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX dining_table_label_live
  ON "DiningTable" (label) WHERE "removedAt" IS NULL;
ALTER TABLE "DiningTable" ADD CONSTRAINT dining_table_seats CHECK (seats > 0);

-- ── Table service ────────────────────────────────────────────────────────
-- One open bill per table.
CREATE UNIQUE INDEX bill_one_open_per_table
  ON "Bill" ("tableId") WHERE status = 'open' AND "tableId" IS NOT NULL;

ALTER TABLE "Bill" ADD CONSTRAINT bill_kind_shape CHECK (
  (kind = 'table' AND "tableId" IS NOT NULL) OR
  (kind = 'tab' AND "tableId" IS NULL AND "tabName" IS NOT NULL)
);
ALTER TABLE "Bill" ADD CONSTRAINT bill_void_reason
  CHECK (status <> 'voided' OR "voidReason" IS NOT NULL);

ALTER TABLE "Round" ADD CONSTRAINT round_reject_note CHECK (
  "rejectReason" IS DISTINCT FROM 'other' OR "rejectNote" IS NOT NULL
);
ALTER TABLE "RoundItem" ADD CONSTRAINT round_item_quantity CHECK (quantity > 0);
ALTER TABLE "RoundItem" ADD CONSTRAINT round_item_price CHECK ("unitPrice" > 0);

-- One open guest call per table.
CREATE UNIQUE INDEX table_call_one_open
  ON "TableCall" ("tableId") WHERE status = 'open';

-- ── Billing ──────────────────────────────────────────────────────────────
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_amount CHECK (amount >= 0);
ALTER TABLE "BillPartLine" ADD CONSTRAINT bill_part_line_quantity CHECK (quantity > 0);
ALTER TABLE "BillPart" ADD CONSTRAINT bill_part_amount CHECK ("amountDue" >= 0);

ALTER TABLE "Payment" ADD CONSTRAINT payment_one_target CHECK (
  num_nonnulls("billPartId", "folioId") = 1
);
ALTER TABLE "Payment" ADD CONSTRAINT payment_amounts CHECK (amount > 0 AND tip >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT payment_reference_rules CHECK (
  (entry <> 'pos' OR reference IS NOT NULL) AND
  (entry <> 'gateway' OR reference IS NOT NULL) AND
  (entry <> 'manual' OR (reference IS NOT NULL AND "manualReason" IS NOT NULL)) AND
  (entry <> 'room_charge' OR ("billPartId" IS NOT NULL AND method = 'room'))
);

ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_one_target CHECK (
  num_nonnulls("billPartId", "folioId") = 1
);
-- One waiting charge per bill part, and per folio.
CREATE UNIQUE INDEX gateway_charge_one_pending_part
  ON "GatewayCharge" ("billPartId") WHERE status = 'pending';
CREATE UNIQUE INDEX gateway_charge_one_pending_folio
  ON "GatewayCharge" ("folioId") WHERE status = 'pending';

-- ── Lounge ───────────────────────────────────────────────────────────────
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_times CHECK ("endsAt" > "startsAt");
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_party CHECK ("partySize" > 0);
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_place CHECK (
  "sectionId" IS NOT NULL OR "tableId" IS NOT NULL
);
-- No two live reservations overlap on one table. Needs btree_gist.
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_no_overlap
  EXCLUDE USING gist (
    "tableId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE (status IN ('booked', 'seated') AND "tableId" IS NOT NULL);

ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_shape CHECK (
  (kind = 'room' AND "checkInDate" IS NOT NULL AND "checkOutDate" > "checkInDate") OR
  (kind = 'lounge' AND "startsAt" IS NOT NULL)
);
ALTER TABLE "BookingRequest" ADD CONSTRAINT booking_request_decline_reason CHECK (
  status <> 'declined' OR "declineReason" IS NOT NULL
);

-- ── Inn ──────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX room_number_live
  ON "Room" (number) WHERE "removedAt" IS NULL;
ALTER TABLE "RoomType" ADD CONSTRAINT room_type_rate CHECK ("nightlyRate" > 0 AND "maxGuests" > 0);
ALTER TABLE "Room" ADD CONSTRAINT room_ooo_note CHECK (
  status <> 'out_of_order' OR "outOfOrderNote" IS NOT NULL
);

ALTER TABLE "Booking" ADD CONSTRAINT booking_dates CHECK ("checkOutDate" > "checkInDate");
-- A room is never in two live bookings on the same night.
ALTER TABLE "Booking" ADD CONSTRAINT booking_room_no_overlap
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkInDate", "checkOutDate", '[)') WITH &&
  ) WHERE (status IN ('booked', 'checked_in') AND "roomId" IS NOT NULL);

ALTER TABLE "FolioLine" ADD CONSTRAINT folio_line_shape CHECK (
  (kind = 'night' AND "nightDate" IS NOT NULL AND amount > 0) OR
  (kind = 'room_charge' AND "paymentId" IS NOT NULL AND amount > 0) OR
  (kind = 'payment' AND "paymentId" IS NOT NULL AND amount < 0) OR
  (kind = 'reversal' AND "reversesId" IS NOT NULL AND reason IS NOT NULL)
);

-- ── Stock ────────────────────────────────────────────────────────────────
ALTER TABLE "StockMovement" ADD CONSTRAINT stock_movement_reason CHECK (
  kind NOT IN ('waste', 'count_adjust') OR reason IS NOT NULL
);

-- ── Append-only tables ───────────────────────────────────────────────────
-- Rejects UPDATE and DELETE for every role, the table owner included.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_entry_append_only
  BEFORE UPDATE OR DELETE ON "AuditEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER folio_line_append_only
  BEFORE UPDATE OR DELETE ON "FolioLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER stock_movement_append_only
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER room_status_log_append_only
  BEFORE UPDATE OR DELETE ON "RoomStatusLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- TRUNCATE skips row triggers, so block it too.
CREATE TRIGGER audit_entry_no_truncate
  BEFORE TRUNCATE ON "AuditEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- ── Database roles ───────────────────────────────────────────────────────
-- Migrations run as flamingo_owner. The app connects as flamingo_app, which
-- can read and write business tables but only INSERT into append-only ones.
-- (Run once per environment, outside Prisma migrations, by
-- packages/db/scripts/create-roles.sql.)
--
-- REVOKE UPDATE, DELETE, TRUNCATE ON "AuditEntry", "FolioLine",
--   "StockMovement", "RoomStatusLog" FROM flamingo_app;
