import { z } from "zod";
import { stationSchema } from "./menu";

/**
 * Table service (EPIC-03 table-service, cashier-approval, station-tickets
 * and customer-calls specs; design.md D1 to D8). Money is integer santim,
 * ids are UUIDs, times are ISO 8601 strings. The lanes that build each use
 * case may adjust a shape here in the same change.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const person = z.object({ id: z.uuid(), name: z.string() });
const santim = z.int();
const note = z.string().trim().max(200);

// ── Bills and tabs (D2, D3) ──────────────────────────────────────────────

export const billKindSchema = z.enum(["table", "tab"]).meta({ id: "BillKind" });
export type BillKind = z.infer<typeof billKindSchema>;

export const billStatusSchema = z.enum(["open", "paid", "voided"]).meta({ id: "BillStatus" });
export type BillStatus = z.infer<typeof billStatusSchema>;

/** `POST /bills`: open the table's bill, or get the one already open (D3). */
export const openBillSchema = z.object({ tableId: id }).meta({ id: "OpenBill" });
export type OpenBill = z.infer<typeof openBillSchema>;

/** `POST /tabs`: a bill for a guest at the counter, by name. */
export const openTabSchema = z
  .object({ tabName: z.string().trim().min(1, "Enter the guest's name").max(60) })
  .meta({ id: "OpenTab" });
export type OpenTab = z.infer<typeof openTabSchema>;

/** `POST /tabs/{id}/move`: the tab becomes the free table's bill (D3). */
export const moveTabSchema = z.object({ tableId: id }).meta({ id: "MoveTab" });
export type MoveTab = z.infer<typeof moveTabSchema>;

// ── Rounds (D4, D5) ──────────────────────────────────────────────────────

export const roundStatusSchema = z
  .enum(["draft", "pending", "rejected", "approved", "served"])
  .meta({ id: "RoundStatus" });
export type RoundStatus = z.infer<typeof roundStatusSchema>;

export const rejectReasonSchema = z
  .enum(["item_unavailable", "wrong_table", "needs_clarification", "other"], {
    error: "Choose a reason",
  })
  .meta({ id: "RejectReason" });
export type RejectReason = z.infer<typeof rejectReasonSchema>;

/** One line of a round, with the names, station and price copied when it was added. */
export const roundItemSchema = z
  .object({
    id: z.uuid(),
    menuItemId: z.uuid(),
    serveId: z.uuid(),
    itemName: z.string(),
    serveName: z.string(),
    station: stationSchema,
    unitPrice: santim,
    quantity: z.int(),
    note: z.string().nullable(),
    /** Set at approval: the station ticket this line is on. */
    ticketId: z.uuid().nullable(),
  })
  .meta({ id: "RoundItem" });
export type RoundItemView = z.infer<typeof roundItemSchema>;

/** Every state the schema has; this epic uses `queued`, `ready` and `served` (Q-09). */
export const ticketStatusSchema = z
  .enum(["queued", "preparing", "on_hold", "ready", "served", "cancelled"])
  .meta({ id: "TicketStatus" });
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

/**
 * One of a round's station tickets, as the bill screen shows it: its number
 * and state, for "Mark served" on the ready ones (D10). A cancelled ticket
 * is kept, with its status, so every line's `ticketId` is one of these.
 */
export const roundTicketSchema = z
  .object({
    id: z.uuid(),
    station: stationSchema,
    /** "B-12", "K-104" (DEC-0034). */
    label: z.string(),
    status: ticketStatusSchema,
    readyAt: when.nullable(),
    servedAt: when.nullable(),
  })
  .meta({ id: "RoundTicket" });
export type RoundTicketView = z.infer<typeof roundTicketSchema>;

export const roundSchema = z
  .object({
    id: z.uuid(),
    billId: z.uuid(),
    /** 1, 2, 3 within the bill. */
    seq: z.int(),
    status: roundStatusSchema,
    items: z.array(roundItemSchema),
    /** Made at approval, so empty until then; bar before kitchen (D5). */
    tickets: z.array(roundTicketSchema),
    /** Σ unitPrice × quantity. */
    subtotal: santim,
    sentAt: when.nullable(),
    decidedAt: when.nullable(),
    decidedBy: person.nullable(),
    rejectReason: rejectReasonSchema.nullable(),
    rejectNote: z.string().nullable(),
    version: z.int(),
  })
  .meta({ id: "Round" });
export type RoundView = z.infer<typeof roundSchema>;

/** A bill with its rounds, as the bill screen shows it (D10). */
export const billSchema = z
  .object({
    id: z.uuid(),
    /** The bill's number, shown as "#1042". */
    number: z.int(),
    kind: billKindSchema,
    status: billStatusSchema,
    table: z.object({ id: z.uuid(), label: z.string() }).nullable(),
    tabName: z.string().nullable(),
    owner: person,
    openedAt: when,
    /** Lines of approved and served rounds (D8). */
    total: santim,
    /** Lines of pending rounds: "Not yet approved". */
    pendingTotal: santim,
    rounds: z.array(roundSchema),
    version: z.int(),
  })
  .meta({ id: "Bill" });
export type BillView = z.infer<typeof billSchema>;

/** `POST /bills/{id}/draft/items`: a serve of an item, added to the bill's draft (D4). */
export const addDraftItemSchema = z
  .object({
    serveId: id,
    quantity: z.int("Enter a whole number").positive("Enter at least 1").max(99),
    note: note.optional(),
  })
  .meta({ id: "AddDraftItem" });
export type AddDraftItem = z.infer<typeof addDraftItemSchema>;

/** `PATCH /bills/{id}/draft/items/{itemId}`: change a draft line. */
export const updateDraftItemSchema = z
  .object({
    quantity: z.int("Enter a whole number").positive("Enter at least 1").max(99),
    note: note.nullable().optional(),
  })
  .meta({ id: "UpdateDraftItem" });
export type UpdateDraftItem = z.infer<typeof updateDraftItemSchema>;

/**
 * Sent as the `details.prices` of the `conflict` that stops a send when a
 * price changed since the line was added (D4). The draft already holds the
 * new prices; sending again goes through.
 */
export const priceChangeSchema = z
  .object({
    roundItemId: z.uuid(),
    itemName: z.string(),
    serveName: z.string(),
    oldPrice: santim,
    newPrice: santim,
  })
  .meta({ id: "PriceChange" });
export type PriceChange = z.infer<typeof priceChangeSchema>;

/** `POST /rounds/{id}/reject`. A note is required for "Other" (`round_reject_note`). */
export const rejectRoundSchema = z
  .object({ reason: rejectReasonSchema, note: note.optional() })
  .refine((input) => input.reason !== "other" || (input.note ?? "").length > 0, {
    message: "Say what is wrong",
    path: ["note"],
  })
  .meta({ id: "RejectRound" });
export type RejectRound = z.infer<typeof rejectRoundSchema>;

/** One pending round in the cashier's queue, oldest `sentAt` first (D8). */
export const approvalQueueEntrySchema = z
  .object({
    round: roundSchema,
    bill: z.object({ id: z.uuid(), number: z.int(), label: z.string() }),
    owner: person,
  })
  .meta({ id: "ApprovalQueueEntry" });
export type ApprovalQueueEntry = z.infer<typeof approvalQueueEntrySchema>;

// ── Station tickets (D5, D6) ─────────────────────────────────────────────

export const ticketSchema = z
  .object({
    id: z.uuid(),
    station: stationSchema,
    /** Counts from 1 each business day per station (DEC-0034). */
    number: z.int(),
    /** "B-12", "K-104". */
    label: z.string(),
    status: ticketStatusSchema,
    bill: z.object({ id: z.uuid(), label: z.string(), kind: billKindSchema }),
    owner: person,
    items: z.array(
      z.object({
        itemName: z.string(),
        serveName: z.string(),
        quantity: z.int(),
        note: z.string().nullable(),
      }),
    ),
    approvedAt: when,
    readyAt: when.nullable(),
    servedAt: when.nullable(),
    version: z.int(),
  })
  .meta({ id: "Ticket" });
export type TicketView = z.infer<typeof ticketSchema>;

/** `GET /stations/{station}/tickets` (D8). Late is worked out on the screen (D6). */
export const stationQueueSchema = z
  .object({
    station: stationSchema,
    /** Oldest first. */
    queued: z.array(ticketSchema),
    /** "Ready for pickup". */
    ready: z.array(ticketSchema),
    /** Served in the last two hours, newest first. */
    served: z.array(ticketSchema),
    /** A queued ticket older than this since approval is late (`VenueSettings`). */
    lateTicketMinutes: z.int(),
  })
  .meta({ id: "StationQueue" });
export type StationQueue = z.infer<typeof stationQueueSchema>;

// ── The floor (D8) ───────────────────────────────────────────────────────

/** Most urgent first, as the table board orders them (D8). */
export const TABLE_STATUSES = [
  "ready_to_serve",
  "sent_back",
  "awaiting_cashier",
  "preparing",
  "not_sent",
  "seated",
] as const;
export const tableStatusSchema = z.enum(TABLE_STATUSES).meta({ id: "TableStatus" });
export type TableStatus = z.infer<typeof tableStatusSchema>;

export const tableBoardSchema = z
  .object({
    sections: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        tables: z.array(
          z.object({
            id: z.uuid(),
            label: z.string(),
            seats: z.int(),
            waiter: person.nullable(),
            /** The open bill, or `null` when the table is free. */
            bill: z
              .object({ id: z.uuid(), owner: person, total: santim, status: tableStatusSchema })
              .nullable(),
            /** The open guest call, shown as its own badge. */
            call: z.object({ id: z.uuid(), createdAt: when }).nullable(),
          }),
        ),
      }),
    ),
  })
  .meta({ id: "TableBoard" });
export type TableBoard = z.infer<typeof tableBoardSchema>;

/** `GET /tabs`: open tabs, oldest first. */
export const openTabSummarySchema = z
  .object({ id: z.uuid(), tabName: z.string(), owner: person, total: santim, openedAt: when })
  .meta({ id: "OpenTabSummary" });
export type OpenTabSummary = z.infer<typeof openTabSummarySchema>;

// ── Guest calls (D7) ─────────────────────────────────────────────────────

export const tableCallStatusSchema = z
  .enum(["open", "attended", "cancelled"])
  .meta({ id: "TableCallStatus" });
export type TableCallStatus = z.infer<typeof tableCallStatusSchema>;

export const tableCallSchema = z
  .object({
    id: z.uuid(),
    table: z.object({ id: z.uuid(), label: z.string(), sectionName: z.string() }),
    status: tableCallStatusSchema,
    /** The table's waiter; `null` sends it to every signed-in waiter (DEC-0035). */
    waiter: person.nullable(),
    createdAt: when,
    attendedAt: when.nullable(),
    attendedBy: person.nullable(),
  })
  .meta({ id: "TableCall" });
export type TableCallView = z.infer<typeof tableCallSchema>;

/** `POST /api/public/tables/{qrCode}/call`: the same answer for a new call and a repeat. */
export const guestCallResultSchema = z
  .object({ message: z.string() })
  .meta({ id: "GuestCallResult" });
export type GuestCallResult = z.infer<typeof guestCallResultSchema>;
