import { z } from "zod";
import { MAX_PRICE_SANTIM } from "./menu";
import { billKindSchema, billStatusSchema } from "./service";

/**
 * Bill payment (EPIC-04): what is owed after discounts and comps, the parts
 * a bill is split into, the payments that pay them, void, the review list
 * and the payment settings. Money is integer santim (DEC-0021). The views
 * list every value the database has; the inputs only what staff may choose.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), name: z.string() });
const santim = z.int();
const reason = (message: string) => z.string().trim().min(1, message).max(200);
const tip = z
  .int("Enter the tip in whole santim")
  .nonnegative("The tip cannot be negative")
  .max(MAX_PRICE_SANTIM, "Enter a smaller tip");

// ── Methods and entries (EPIC-04/D4) ──────────────────────────────────────

/** Every method a payment can have. `mpesa` waits for Q-10; `room` for `add-inn-stays`. */
export const paymentMethodSchema = z
  .enum(["cash", "card", "telebirr", "cbe_birr", "mpesa", "room"])
  .meta({ id: "PaymentMethod" });
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/**
 * The methods a provider charges, as staff may choose them: mobile money,
 * and card through the provider's card form (DEC-0043).
 */
export const gatewayMethodSchema = z
  .enum(["card", "telebirr", "cbe_birr"], { error: "Choose Card, Telebirr or CBE Birr" })
  .meta({ id: "GatewayMethod" });
export type GatewayMethod = z.infer<typeof gatewayMethodSchema>;

/** How a payment was confirmed. */
export const paymentEntrySchema = z
  .enum(["counter", "gateway", "pos", "manual", "room_charge"])
  .meta({ id: "PaymentEntry" });
export type PaymentEntry = z.infer<typeof paymentEntrySchema>;

/** The providers behind the payment port (DEC-0041). */
export const paymentProviderSchema = z
  .enum(["chapa", "yagoutpay", "simulated"], { error: "Choose a provider" })
  .meta({ id: "PaymentProvider" });
export type PaymentProvider = z.infer<typeof paymentProviderSchema>;

// ── Adjustments (EPIC-04/D5) ──────────────────────────────────────────────

export const adjustmentKindSchema = z
  .enum(["discount_percent", "discount_amount", "comp"])
  .meta({ id: "AdjustmentKind" });
export type AdjustmentKind = z.infer<typeof adjustmentKindSchema>;

export const adjustmentStatusSchema = z
  .enum(["pending_approval", "applied", "declined", "removed"])
  .meta({ id: "AdjustmentStatus" });
export type AdjustmentStatus = z.infer<typeof adjustmentStatusSchema>;

export const adjustmentSchema = z
  .object({
    id: z.uuid(),
    kind: adjustmentKindSchema,
    /** Basis points for a percentage (1000 = 10%), santim for an amount, 0 for a comp. */
    value: z.int(),
    /** Santim it takes off the bill as it stands now; 0 while waiting for approval. */
    amount: santim,
    /** The line it is on; `null` for the whole bill. */
    roundItemId: z.uuid().nullable(),
    reason: z.string(),
    status: adjustmentStatusSchema,
    requestedBy: person,
    requestedAt: when,
    decidedBy: person.nullable(),
    decidedAt: when.nullable(),
  })
  .meta({ id: "Adjustment" });
export type AdjustmentView = z.infer<typeof adjustmentSchema>;

const adjustmentReason = reason("Enter a reason");

/** `POST /bills/{id}/adjustments`. A reason is always required. */
export const applyAdjustmentSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("discount_percent"),
      /** Basis points: 1000 is 10%. */
      percent: z
        .int("Enter the percentage in basis points")
        .min(1, "Enter a percentage above zero")
        .max(10_000, "A discount cannot be more than 100%"),
      roundItemId: id.optional(),
      reason: adjustmentReason,
    }),
    z.object({
      kind: z.literal("discount_amount"),
      amount: z
        .int("Enter the amount in whole santim")
        .positive("Enter an amount above zero")
        .max(MAX_PRICE_SANTIM, "Enter a smaller amount"),
      roundItemId: id.optional(),
      reason: adjustmentReason,
    }),
    z.object({ kind: z.literal("comp"), roundItemId: id, reason: adjustmentReason }),
  ])
  .meta({ id: "ApplyAdjustment" });
export type ApplyAdjustment = z.infer<typeof applyAdjustmentSchema>;

// ── Parts and splits (EPIC-04/D3) ─────────────────────────────────────────

export const MAX_BILL_PARTS = 20;

export const splitModeSchema = z.enum(["whole", "even", "by_item"]).meta({ id: "SplitMode" });
export type SplitMode = z.infer<typeof splitModeSchema>;

/** Live parts only: replaced ones are not shown. */
export const billPartStatusSchema = z.enum(["due", "paid"]).meta({ id: "BillPartStatus" });
export type BillPartStatus = z.infer<typeof billPartStatusSchema>;

/** `POST /bills/{id}/split` evenly. */
export const splitEvenlySchema = z
  .object({
    mode: z.literal("even"),
    parts: z
      .int("Enter a whole number of parts")
      .min(2, "Split into 2 parts or more")
      .max(MAX_BILL_PARTS, `Split into ${MAX_BILL_PARTS} parts or fewer`),
  })
  .meta({ id: "SplitEvenly" });
export type SplitEvenly = z.infer<typeof splitEvenlySchema>;

const assignedLineSchema = z.object({
  roundItemId: id,
  quantity: z.int("Enter a whole number").positive("Enter at least 1"),
});

/**
 * `POST /bills/{id}/split` by item: each part's line quantities. That every
 * unit is in exactly one part is checked against the bill (`validation`).
 */
export const splitByItemSchema = z
  .object({
    mode: z.literal("by_item"),
    parts: z
      .array(z.object({ lines: z.array(assignedLineSchema).min(1, "Put something in each part") }))
      .min(2, "Split into 2 parts or more")
      .max(MAX_BILL_PARTS, `Split into ${MAX_BILL_PARTS} parts or fewer`),
  })
  .meta({ id: "SplitByItem" });
export type SplitByItem = z.infer<typeof splitByItemSchema>;

/** `POST /bills/{id}/split`: evenly, by item, or back to one whole part. */
export const splitBillSchema = z
  .discriminatedUnion("mode", [
    z.object({ mode: z.literal("whole") }),
    splitEvenlySchema,
    splitByItemSchema,
  ])
  .meta({ id: "SplitBill" });
export type SplitBill = z.infer<typeof splitBillSchema>;

// ── Payments (EPIC-04/D4, D10) ────────────────────────────────────────────

export const paymentSchema = z
  .object({
    id: z.uuid(),
    method: paymentMethodSchema,
    entry: paymentEntrySchema,
    /** Santim applied to the part, without the tip. */
    amount: santim,
    /** Santim, credited to the bill's owner; never revenue. */
    tip: santim,
    /** The provider's transaction reference, the POS approval code, or the typed reference. */
    reference: z.string().nullable(),
    manualReason: z.string().nullable(),
    /** A provider confirmed after the part was settled another way (EPIC-04/D9). */
    isOverpayment: z.boolean(),
    takenBy: person,
    at: when,
    reviewedBy: person.nullable(),
    reviewedAt: when.nullable(),
  })
  .meta({ id: "Payment" });
export type PaymentView = z.infer<typeof paymentSchema>;

const reference = z
  .string()
  .trim()
  .min(1, "Enter the reference")
  .max(100, "Enter a shorter reference");

/**
 * `POST /bill-parts/{id}/payments`: what staff type in. Telebirr, CBE Birr
 * and card through a provider are charges (`startChargeSchema`), never typed.
 */
export const recordPaymentSchema = z
  .discriminatedUnion("entry", [
    z.object({ entry: z.literal("counter"), method: z.literal("cash"), tip: tip.optional() }),
    z.object({
      entry: z.literal("pos"),
      method: z.literal("card"),
      /** The POS terminal's approval reference (DEC-0010). */
      reference: reference.meta({ description: "The POS approval reference" }),
      /**
       * Why the card is typed in instead of charged: needed while a provider
       * is set for Card, and then the payment is listed for review
       * (DEC-0043, EPIC-04/D10).
       */
      reason: reason("Say why the card is not charged through the provider").optional(),
      tip: tip.optional(),
    }),
    z.object({
      entry: z.literal("manual"),
      method: z.enum(["card", "telebirr", "cbe_birr"], { error: "Choose a method" }),
      reference,
      reason: reason("Say why it is entered by hand"),
      tip: tip.optional(),
    }),
  ])
  .meta({ id: "RecordPayment" });
export type RecordPayment = z.infer<typeof recordPaymentSchema>;

/** A charge waiting on a part, as the bill's payment view shows it. */
const pendingChargeSchema = z.object({
  id: z.uuid(),
  method: paymentMethodSchema,
  amount: santim,
  expiresAt: when,
});

export const billPartSchema = z
  .object({
    id: z.uuid(),
    /** 1-based. */
    index: z.int(),
    mode: splitModeSchema,
    amountDue: santim,
    status: billPartStatusSchema,
    paidAt: when.nullable(),
    /** For a by-item split: the units of each line in this part. */
    lines: z.array(assignedLineSchema),
    payments: z.array(paymentSchema),
    pendingCharge: pendingChargeSchema.nullable(),
    version: z.int(),
  })
  .meta({ id: "BillPart" });
export type BillPartView = z.infer<typeof billPartSchema>;

/** Why payment is not open yet (EPIC-04/D2); `null` in `BillPayment.lock` when it is. */
export const paymentLockSchema = z
  .enum(["nothing_served", "not_served", "adjustment_pending", "closed"])
  .meta({ id: "PaymentLock" });
export type PaymentLock = z.infer<typeof paymentLockSchema>;

/** `GET /bills/{id}/payment`: what the bill owes and how it is being paid. */
export const billPaymentSchema = z
  .object({
    bill: z.object({
      id: z.uuid(),
      number: z.int(),
      kind: billKindSchema,
      /** "Table 4" or the tab's name. */
      label: z.string(),
      status: billStatusSchema,
      owner: person,
    }),
    lock: paymentLockSchema.nullable(),
    /**
     * Σ unit price × quantity of the approved and served lines (EPIC-03/D8);
     * while payment is open, every round is served.
     */
    subtotal: santim,
    adjustments: z.array(adjustmentSchema),
    /** Σ the applied adjustments' amounts. */
    discountTotal: santim,
    /** What is owed: subtotal less the applied adjustments. */
    total: santim,
    /** Σ the parts' payments, overpayments and tips left out. */
    paid: santim,
    due: santim,
    tips: santim,
    parts: z.array(billPartSchema),
    version: z.int(),
  })
  .meta({ id: "BillPayment" });
export type BillPaymentView = z.infer<typeof billPaymentSchema>;

// ── Paid bills (EPIC-04/D1, amendment; spec "Look up a payment") ──────────

/** Rows in one page; no other size. */
export const PAID_BILLS_PAGE_SIZE = 50;
export const BAD_PAGE_CURSOR = "This link to a page is no longer valid";
/** A list's `cursor`: the `nextCursor` of its page before, and only that list's. */
export const pageCursorSchema = z
  .string()
  .min(1, BAD_PAGE_CURSOR)
  .max(200, BAD_PAGE_CURSOR)
  .optional();

/** `GET /paid-bills?q=&cursor=`. The cursor carries no search: send the same `q` with it. */
export const paidBillListQuerySchema = z.object({
  /** The bill's exact number, or part of its table, tab name or a payment's reference. */
  q: z.string().trim().max(100, "Enter a shorter search").optional(),
  cursor: pageCursorSchema,
});
export type PaidBillListQuery = z.infer<typeof paidBillListQuerySchema>;

/** A paid bill to open with `GET /bills/{id}/payment`, which has the references. */
export const paidBillSchema = z
  .object({
    id: z.uuid(),
    number: z.int(),
    kind: billKindSchema,
    /** "Table 4" or the tab's name. */
    label: z.string(),
    owner: person,
    paidAt: when,
    /** Σ its payments, overpayments and tips left out, as `BillPayment.paid`. */
    paid: santim,
    /** Each method that paid it, once, in the order paid. */
    methods: z.array(paymentMethodSchema),
  })
  .meta({ id: "PaidBill" });
export type PaidBillView = z.infer<typeof paidBillSchema>;

export const paidBillListSchema = z
  .object({
    /** Last paid first, 50 a page. */
    bills: z.array(paidBillSchema),
    /** `null` on the last page. */
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "PaidBillList" });
export type PaidBillList = z.infer<typeof paidBillListSchema>;

// ── Void (EPIC-04/D6) ─────────────────────────────────────────────────────

/** `POST /bills/{id}/void`, admin only. */
export const voidBillSchema = z
  .object({ reason: reason("Say why the bill is voided") })
  .meta({ id: "VoidBill" });
export type VoidBill = z.infer<typeof voidBillSchema>;

// ── Review list (EPIC-04/D10) ─────────────────────────────────────────────

export const paymentReviewEntrySchema = z
  .object({
    payment: paymentSchema,
    /** The bill paid; `null` for a folio payment, which has `folio` instead. */
    bill: z.object({ id: z.uuid(), number: z.int(), label: z.string() }).nullable(),
    /** A folio payment's folio (EPIC-06/D17), labelled "Room 104 · Ahmed Ali". */
    folio: z.object({ id: z.uuid(), bookingId: z.uuid(), label: z.string() }).optional(),
    /** Why it is listed. */
    flag: z.enum(["manual", "overpayment"]),
  })
  .meta({ id: "PaymentReviewEntry" });
export type PaymentReviewEntry = z.infer<typeof paymentReviewEntrySchema>;

// ── Payment settings (EPIC-04/D12) ────────────────────────────────────────

/** `GET /settings/payments`. */
export const paymentSettingsSchema = z
  .object({
    /** Santim. Adjustments that bring a bill's total above it wait for admin. */
    discountLimit: santim,
    methods: z.array(
      z.object({
        method: gatewayMethodSchema,
        /** The provider set for it; `null` when none is. */
        provider: paymentProviderSchema.nullable(),
        /** The provider new charges use now: the setting, `simulated`, or none (manual only). */
        resolved: paymentProviderSchema.nullable(),
      }),
    ),
    /** The providers switched on in this deployment, which are the only ones that may be chosen. */
    available: z.array(paymentProviderSchema),
    version: z.int(),
  })
  .meta({ id: "PaymentSettings" });
export type PaymentSettingsView = z.infer<typeof paymentSettingsSchema>;

/** `PUT /settings/payments`, with the version read. */
export const updatePaymentSettingsSchema = z
  .object({
    discountLimit: z
      .int("Enter the limit in whole santim")
      .nonnegative("The limit cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller limit"),
    methods: z.array(
      z.object({ method: gatewayMethodSchema, provider: paymentProviderSchema.nullable() }),
    ),
    version: z.int(),
  })
  .meta({ id: "UpdatePaymentSettings" });
export type UpdatePaymentSettings = z.infer<typeof updatePaymentSettingsSchema>;
