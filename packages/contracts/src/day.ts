import { z } from "zod";
import { MAX_PRICE_SANTIM } from "./menu";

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
