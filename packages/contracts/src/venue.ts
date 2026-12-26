import { z } from "zod";

/**
 * Sections, tables and waiter assignment (EPIC-02 venue-layout spec,
 * design.md D7 to D9). Ids are UUIDs.
 */

const id = z.uuid();
const name = z.string().trim().min(1, "Enter a name").max(100);
const version = z.int().nonnegative();

/** The most seats one table may have. */
export const MAX_TABLE_SEATS = 100;

// ── Sections ─────────────────────────────────────────────────────────────

export const sectionSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    sortOrder: z.int(),
    /** Send it back with an edit, so a change made since loading is not overwritten (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "Section" });
export type SectionView = z.infer<typeof sectionSchema>;

export const createSectionSchema = z.object({ name }).meta({ id: "CreateSection" });
export type CreateSection = z.infer<typeof createSectionSchema>;

export const updateSectionSchema = z.object({ name, version }).meta({ id: "UpdateSection" });
export type UpdateSection = z.infer<typeof updateSectionSchema>;

/** `PUT /venue/sections/order`: every live section's id, in the new order. */
export const reorderSectionsSchema = z
  .object({
    ids: z
      .array(id)
      .min(1)
      .max(200)
      .refine((ids) => new Set(ids).size === ids.length, "Each id may appear only once"),
  })
  .meta({ id: "ReorderSections" });
export type ReorderSections = z.infer<typeof reorderSectionsSchema>;

// ── Tables ───────────────────────────────────────────────────────────────

const label = z.string().trim().min(1, "Enter a label").max(20);
const seats = z
  .int("Enter a whole number of seats")
  .positive("A table needs at least one seat")
  .max(MAX_TABLE_SEATS);

/** A table as the admin tables screen and the table board show it. */
export const diningTableSchema = z
  .object({
    id: z.uuid(),
    /** "V1", "L2". Unique among live tables, ignoring case (D7). */
    label: z.string(),
    sectionId: z.uuid(),
    seats: z.int(),
    /** The assigned waiter, or `null`. */
    waiter: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    /** False while it has an open bill or a reservation that has not ended (D7). */
    removable: z.boolean(),
    version: z.int(),
  })
  .meta({ id: "DiningTable" });
export type DiningTableView = z.infer<typeof diningTableSchema>;

export const createDiningTableSchema = z
  .object({ label, sectionId: id, seats })
  .meta({ id: "CreateDiningTable" });
export type CreateDiningTable = z.infer<typeof createDiningTableSchema>;

/** Edit a table, or move it to another section. */
export const updateDiningTableSchema = z
  .object({ label, sectionId: id, seats, version })
  .meta({ id: "UpdateDiningTable" });
export type UpdateDiningTable = z.infer<typeof updateDiningTableSchema>;

/** `PUT /venue/tables/{id}/waiter`: an active waiter's id, or `null` to unassign (D9). */
export const assignWaiterSchema = z
  .object({ waiterId: id.nullable(), version })
  .meta({ id: "AssignWaiter" });
export type AssignWaiter = z.infer<typeof assignWaiterSchema>;

/** `POST /venue/tables/share-evenly`: every live table with the waiter it now has. */
export const shareEvenlyResultSchema = z
  .object({ tables: z.array(diningTableSchema) })
  .meta({ id: "ShareEvenlyResult" });
export type ShareEvenlyResult = z.infer<typeof shareEvenlyResultSchema>;
