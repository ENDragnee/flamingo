import { z } from "zod";
import { pageCursorSchema, paymentMethodSchema } from "./billing";
import { MAX_PRICE_SANTIM } from "./menu";
import { billKindSchema } from "./service";

/**
 * The business day (EPIC-03/D2; `add-bill-payment`'s day-close spec,
 * "Opening float"). This epic opens the day; `add-bill-payment` closes it.
 * Money is integer santim.
 */

export const businessDayStatusSchema = z.enum(["open", "closed"]).meta({ id: "BusinessDayStatus" });
export type BusinessDayStatus = z.infer<typeof businessDayStatusSchema>;

export const businessDaySchema = z
  .object({
    id: z.uuid(),
    /** Counts up for ever, one per day opened. */
    number: z.int(),
    /** The venue's calendar date when it opened, "YYYY-MM-DD", for report ranges. */
    businessDate: z.iso.date(),
    status: businessDayStatusSchema,
    /** Cash in the drawer at the start, in santim. */
    openingFloat: z.int(),
    openedAt: z.iso.datetime({ offset: true }),
    openedBy: z.object({ id: z.uuid(), name: z.string() }),
  })
  .meta({ id: "BusinessDay" });
export type BusinessDayView = z.infer<typeof businessDaySchema>;

/** `GET /day`: the open day, or `null` before the cashier opens it. */
export const currentDaySchema = businessDaySchema.nullable().meta({ id: "CurrentDay" });
export type CurrentDay = z.infer<typeof currentDaySchema>;

/** `POST /day`: open the day with the float counted into the drawer. */
export const openDaySchema = z
  .object({
    openingFloat: z
      .int("Enter the float in whole santim")
      .nonnegative("The float cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller float"),
  })
  .meta({ id: "OpenDay" });
export type OpenDay = z.infer<typeof openDaySchema>;

// ── Day close (EPIC-04/D7; DEC-0008, DEC-0009) ─────────────────────────────

/** One method's takings for the day, overpayments left out. */
export const dayMethodTotalSchema = z
  .object({
    method: paymentMethodSchema,
    /** Santim, tips left out. */
    amount: z.int(),
    tips: z.int(),
    count: z.int(),
  })
  .meta({ id: "DayMethodTotal" });
export type DayMethodTotalView = z.infer<typeof dayMethodTotalSchema>;

/** A bill or tab still open, which keeps the day from closing. */
export const openBillBlockingCloseSchema = z
  .object({
    id: z.uuid(),
    number: z.int(),
    kind: billKindSchema,
    /** "Table 4" or the tab's name. */
    label: z.string(),
    owner: z.object({ id: z.uuid(), name: z.string() }),
    total: z.int(),
  })
  .meta({ id: "OpenBillBlockingClose" });
export type OpenBillBlockingClose = z.infer<typeof openBillBlockingCloseSchema>;

/** `GET /day/close`: what closing the open day would record. */
export const dayClosePreviewSchema = z
  .object({
    day: businessDaySchema,
    /** Empty when the day may close (spec "Tab still open"). */
    openBills: z.array(openBillBlockingCloseSchema),
    totals: z.array(dayMethodTotalSchema),
    /** Float plus the day's cash payments and their tips, bills and folios alike (ARCH-009 §6). */
    expectedCash: z.int(),
  })
  .meta({ id: "DayClosePreview" });
export type DayClosePreview = z.infer<typeof dayClosePreviewSchema>;

/**
 * `POST /day/close`. The note is required when the count differs from
 * expected cash; only the server knows that, so it answers `validation` on
 * `note` (spec "Close with a difference and no note").
 */
export const closeDaySchema = z
  .object({
    countedCash: z
      .int("Enter the cash in whole santim")
      .nonnegative("The count cannot be negative")
      .max(MAX_PRICE_SANTIM, "Enter a smaller count"),
    note: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
  })
  .meta({ id: "CloseDay" });
export type CloseDay = z.infer<typeof closeDaySchema>;

/** `GET /days/{id}` for a closed day: read-only (spec "View a closed day"). */
export const closedDaySchema = z
  .object({
    day: businessDaySchema,
    closedAt: z.iso.datetime({ offset: true }),
    closedBy: z.object({ id: z.uuid(), name: z.string() }),
    totals: z.array(dayMethodTotalSchema),
    expectedCash: z.int(),
    countedCash: z.int(),
    /** Counted less expected: negative means the drawer is short. */
    cashDifference: z.int(),
    note: z.string().nullable(),
  })
  .meta({ id: "ClosedDay" });
export type ClosedDayView = z.infer<typeof closedDaySchema>;

/** Rows in one page; no other size. */
export const CLOSED_DAYS_PAGE_SIZE = 50;

/** `GET /days?cursor=`. */
export const closedDayListQuerySchema = z.object({ cursor: pageCursorSchema });
export type ClosedDayListQuery = z.infer<typeof closedDayListQuerySchema>;

/** A closed day to open with `GET /days/{id}`, which has its totals and note. */
export const closedDayEntrySchema = z
  .object({
    id: z.uuid(),
    number: z.int(),
    businessDate: z.iso.date(),
    closedAt: z.iso.datetime({ offset: true }),
    closedBy: z.object({ id: z.uuid(), name: z.string() }),
    expectedCash: z.int(),
    countedCash: z.int(),
    /** Counted less expected: negative means the drawer is short. */
    cashDifference: z.int(),
  })
  .meta({ id: "ClosedDayEntry" });
export type ClosedDayEntry = z.infer<typeof closedDayEntrySchema>;

export const closedDayListSchema = z
  .object({
    /** Newest first, 50 a page. The open day is not in it. */
    days: z.array(closedDayEntrySchema),
    /** `null` on the last page. */
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "ClosedDayList" });
export type ClosedDayList = z.infer<typeof closedDayListSchema>;
