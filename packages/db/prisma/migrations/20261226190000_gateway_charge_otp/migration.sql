-- FEATURE-0410 (EPIC-04/D8): what the guest must do is kept with the charge,
-- so the waiting sheet shows it again after a reload. A payment code is
-- `paymentCode`; a one-time code is its length here; neither is a USSD prompt.
ALTER TABLE "GatewayCharge" ADD COLUMN "otpLength" INTEGER;

ALTER TABLE "GatewayCharge" ADD CONSTRAINT gateway_charge_otp_length
  CHECK ("otpLength" IS NULL OR ("otpLength" BETWEEN 4 AND 8 AND "paymentCode" IS NULL));
