-- FEATURE-0411 (DEC-0043, EPIC-04/D8, D12, D13): card is charged through the
-- provider's direct pay, as mobile money is. The Prisma part comes from
-- `prisma migrate dev --create-only`; the rules Prisma cannot express follow.

-- A card charge takes no phone, and its card form is kept with it, so the
-- payment sheet opens it again after a reload, as `otpLength` and
-- `paymentCode` do.
ALTER TABLE "GatewayCharge" ADD COLUMN     "formUrl" TEXT,
ALTER COLUMN "phoneMasked" DROP NOT NULL;

-- ── Card joins the gateway methods ──────────────────────────────────────
ALTER TABLE "GatewayCharge" DROP CONSTRAINT gateway_charge_method;
ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_method
  CHECK (method IN ('card', 'telebirr', 'cbe_birr', 'mpesa'));

ALTER TABLE "PaymentMethodProvider" DROP CONSTRAINT payment_method_provider_method;
ALTER TABLE "PaymentMethodProvider" ADD CONSTRAINT payment_method_provider_method
  CHECK (method IN ('card', 'telebirr', 'cbe_birr', 'mpesa'));

-- As in `bill_payment`, with card confirmed through a charge as well.
ALTER TABLE "Payment" DROP CONSTRAINT payment_entry_method;
ALTER TABLE "Payment" ADD CONSTRAINT payment_entry_method CHECK (
  (entry = 'counter' AND method = 'cash') OR
  (entry = 'pos' AND method = 'card') OR
  (entry = 'gateway' AND method IN ('card', 'telebirr', 'cbe_birr', 'mpesa') AND "chargeId" IS NOT NULL) OR
  (entry = 'manual' AND method IN ('card', 'telebirr', 'cbe_birr', 'mpesa')) OR
  (entry = 'room_charge' AND method = 'room')
);

-- ── A card has no phone; only a card has a form ─────────────────────────
ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_phone
  CHECK ((method = 'card') = ("phoneMasked" IS NULL));

ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_form_url CHECK (
  "formUrl" IS NULL OR (
    method = 'card' AND btrim("formUrl") <> '' AND
    "paymentCode" IS NULL AND "otpLength" IS NULL
  )
);

-- ── The review list ─────────────────────────────────────────────────────
-- A card typed in with the POS reference while a provider is set for Card
-- carries a reason, and is listed like a manual payment (EPIC-04/D10).
DROP INDEX payment_needs_review;
CREATE INDEX payment_needs_review
  ON "Payment" ("at") WHERE "reviewedAt" IS NULL AND (
    entry = 'manual' OR "isOverpayment" OR (entry = 'pos' AND "manualReason" IS NOT NULL)
  );
