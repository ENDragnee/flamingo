-- Bill payment rules (EPIC-04/D13). The Prisma part comes from
-- `prisma migrate diff`, edited: the provider value is renamed in place
-- instead of rebuilding the enum. The rules Prisma cannot express follow.
-- A trigger's error is SQLSTATE 23514 with a message starting with its name,
-- like `ticket_needs_approved_round`; only a bug reaches one.

-- ── Provider names match the packages (DEC-0041) ────────────────────────
ALTER TYPE "PaymentProvider" RENAME VALUE 'yagout' TO 'yagoutpay';

-- ── Parts can be replaced while charges point at them (EPIC-04/D3) ──────
ALTER TYPE "BillPartStatus" ADD VALUE 'replaced';

DROP INDEX "BillPart_billId_index_key";
CREATE INDEX "BillPart_billId_idx" ON "BillPart"("billId");

-- `(billId, index)` is unique among live parts. The new enum value cannot be
-- named in this transaction, so the predicate lists the live statuses.
CREATE UNIQUE INDEX bill_part_index_live
  ON "BillPart" ("billId", "index") WHERE status IN ('due', 'paid');

ALTER TABLE "BillPart" ADD CONSTRAINT bill_part_shape CHECK (
  "index" BETWEEN 1 AND 20 AND
  (status = 'paid') = ("paidAt" IS NOT NULL)
);

-- ── Gateway charges: tip, payment code, who cancelled (EPIC-04/D8) ──────
ALTER TABLE "GatewayCharge" ADD COLUMN "cancelledById" UUID,
ADD COLUMN "paymentCode" TEXT,
ADD COLUMN "tip" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "GatewayCharge" ADD CONSTRAINT "GatewayCharge_cancelledById_fkey"
  FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_amounts
  CHECK (amount > 0 AND tip >= 0 AND tip < amount);
ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_expiry
  CHECK ("expiresAt" > "createdAt");
-- Mobile money only. An integrated POS (FEATURE-0411, Q-02) widens this.
ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_method
  CHECK (method IN ('telebirr', 'cbe_birr', 'mpesa'));
ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_settled
  CHECK (status <> 'succeeded' OR "settledAt" IS NOT NULL);

-- ── Provider per method (DEC-0041, EPIC-04/D12) ─────────────────────────
CREATE TABLE "PaymentMethodProvider" (
    "method" "PaymentMethod" NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedById" UUID,

    CONSTRAINT "PaymentMethodProvider_pkey" PRIMARY KEY ("method")
);

ALTER TABLE "PaymentMethodProvider" ADD CONSTRAINT "PaymentMethodProvider_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PaymentMethodProvider" ADD CONSTRAINT payment_method_provider_method
  CHECK (method IN ('telebirr', 'cbe_birr', 'mpesa'));

-- ── Payments (EPIC-04/D4, D9, D10) ──────────────────────────────────────
-- One payment per part; a late provider confirmation is an extra one.
CREATE UNIQUE INDEX payment_one_per_part
  ON "Payment" ("billPartId") WHERE NOT "isOverpayment" AND "billPartId" IS NOT NULL;

-- Each entry has its method: cash at the counter, card by POS reference,
-- mobile money through a confirmed charge, card or mobile money by hand.
ALTER TABLE "Payment" ADD CONSTRAINT payment_entry_method CHECK (
  (entry = 'counter' AND method = 'cash') OR
  (entry = 'pos' AND method = 'card') OR
  (entry = 'gateway' AND method IN ('telebirr', 'cbe_birr', 'mpesa') AND "chargeId" IS NOT NULL) OR
  (entry = 'manual' AND method IN ('card', 'telebirr', 'cbe_birr', 'mpesa')) OR
  (entry = 'room_charge' AND method = 'room')
);

-- As in `init`, and a blank reference or reason no longer passes.
ALTER TABLE "Payment" DROP CONSTRAINT payment_reference_rules;
ALTER TABLE "Payment" ADD CONSTRAINT payment_reference_rules CHECK (
  (entry NOT IN ('pos', 'gateway', 'manual') OR btrim(coalesce(reference, '')) <> '') AND
  (entry <> 'manual' OR btrim(coalesce("manualReason", '')) <> '') AND
  (entry <> 'room_charge' OR ("billPartId" IS NOT NULL AND method = 'room'))
);

-- Only a provider can confirm a charge late.
ALTER TABLE "Payment" ADD CONSTRAINT payment_overpayment_gateway
  CHECK (NOT "isOverpayment" OR entry = 'gateway');

-- Admin's review list: manual payments and overpayments not yet reviewed.
CREATE INDEX payment_needs_review
  ON "Payment" ("at") WHERE "reviewedAt" IS NULL AND (entry = 'manual' OR "isOverpayment");

-- A payment is never edited or deleted. Its review is set once.
CREATE FUNCTION payment_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_immutable: payment % is never deleted', OLD.id
      USING ERRCODE = '23514';
  END IF;
  IF OLD."reviewedAt" IS NOT NULL
     OR NEW."reviewedAt" IS NULL
     OR NEW."reviewedById" IS NULL
     OR (to_jsonb(NEW) - 'reviewedAt' - 'reviewedById')
        IS DISTINCT FROM (to_jsonb(OLD) - 'reviewedAt' - 'reviewedById') THEN
    RAISE EXCEPTION 'payment_immutable: payment % takes only its review, once', OLD.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_immutable
  BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION payment_immutable();

-- Money is taken only on the open business day (DEC-0008, EPIC-04/D4).
CREATE FUNCTION payment_on_open_day() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  day_status "BusinessDayStatus";
BEGIN
  SELECT status INTO day_status FROM "BusinessDay" WHERE id = NEW."businessDayId";
  IF day_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'payment_on_open_day: business day % is not open', NEW."businessDayId"
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_on_open_day
  BEFORE INSERT ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION payment_on_open_day();

-- ── Adjustments (EPIC-04/D5) ────────────────────────────────────────────
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_value CHECK (
  (kind = 'discount_percent' AND value BETWEEN 1 AND 10000) OR
  (kind = 'discount_amount' AND value > 0) OR
  (kind = 'comp' AND "roundItemId" IS NOT NULL AND value = 0)
);
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_reason CHECK (btrim(reason) <> '');
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_decided CHECK (
  status <> 'declined' OR ("decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL)
);

-- A line has at most one live discount or comp.
CREATE UNIQUE INDEX adjustment_one_live_per_line
  ON "Adjustment" ("roundItemId")
  WHERE "roundItemId" IS NOT NULL AND status IN ('pending_approval', 'applied');

-- ── Bills (EPIC-04/D4, D6) ──────────────────────────────────────────────
ALTER TABLE "Bill" ADD CONSTRAINT bill_closed_at CHECK ((status = 'open') = ("closedAt" IS NULL));
ALTER TABLE "Bill" ADD CONSTRAINT bill_voided_by CHECK (status <> 'voided' OR "voidedById" IS NOT NULL);

-- ── Settings and the business day (EPIC-04/D7) ──────────────────────────
ALTER TABLE "VenueSettings" ADD CONSTRAINT venue_settings_discount_limit
  CHECK ("discountLimit" >= 0);

ALTER TABLE "BusinessDay" ADD CONSTRAINT business_day_money CHECK (
  "openingFloat" >= 0 AND ("countedCash" IS NULL OR "countedCash" >= 0)
);
ALTER TABLE "BusinessDay" ADD CONSTRAINT business_day_closed_shape CHECK (
  status = 'open' OR (
    "closedAt" IS NOT NULL AND "closedById" IS NOT NULL AND
    "expectedCash" IS NOT NULL AND "countedCash" IS NOT NULL AND
    "cashDifference" = "countedCash" - "expectedCash"
  )
);

-- A closed day is never reopened or changed.
CREATE FUNCTION business_day_closed_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'business_day_closed_final: business day % is closed', OLD.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_day_closed_final
  BEFORE UPDATE ON "BusinessDay"
  FOR EACH ROW EXECUTE FUNCTION business_day_closed_final();

-- A day's totals are written while it closes, then frozen with it.
CREATE FUNCTION day_method_total_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  day_id UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD."businessDayId" ELSE NEW."businessDayId" END;
  day_status "BusinessDayStatus";
BEGIN
  SELECT status INTO day_status FROM "BusinessDay" WHERE id = day_id;
  IF day_status IS DISTINCT FROM 'open'
     OR (TG_OP = 'UPDATE' AND OLD."businessDayId" IS DISTINCT FROM NEW."businessDayId") THEN
    RAISE EXCEPTION 'day_method_total_frozen: business day % is closed', day_id
      USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER day_method_total_frozen
  BEFORE INSERT OR UPDATE OR DELETE ON "DayMethodTotal"
  FOR EACH ROW EXECUTE FUNCTION day_method_total_frozen();

-- ── The app's role may not delete a payment ─────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'flamingo_app') THEN
    REVOKE DELETE ON "Payment" FROM flamingo_app;
  END IF;
END;
$$;
