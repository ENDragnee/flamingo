import { queryOptions } from "@tanstack/react-query";
import type { StaffMember } from "@waldo/api-client";
import { pendingRequest, write, type IdPath } from "./request";

/**
 * Stands in for the generated venue client until FEATURE-0201 (task 1.4) adds
 * the contract: routes from EPIC-02/D1, fields from ARCH-009 §3.3.
 */
export interface VenueSection {
  id: string;
  name: string;
  sortOrder: number;
  version: number;
}

export interface VenueTable {
  id: string;
  /** "V1": unique in the whole venue, whatever its case. */
  label: string;
  sectionId: string;
  seats: number;
  waiter: { id: string; name: string } | null;
  /** Why it can't be removed now, or `null` when it can (EPIC-02/D7). */
  inUse: "open_bill" | "reserved" | null;
  version: number;
}

export interface VenueTableDetails {
  label: string;
  sectionId: string;
  seats: number;
}

/** Live sections only. */
export const listVenueSectionsOptions = () =>
  queryOptions({
    queryKey: ["listVenueSections"],
    queryFn: ({ signal }) =>
      pendingRequest<{ data: VenueSection[] }>("/venue/sections", { signal }),
  });

/** Live tables only. */
export const listVenueTablesOptions = () =>
  queryOptions({
    queryKey: ["listVenueTables"],
    queryFn: ({ signal }) => pendingRequest<{ data: VenueTable[] }>("/venue/tables", { signal }),
  });

/**
 * The staff list. Its route is built, but sample tables need sample waiters:
 * use the generated `listStaffOptions` once the tables are real.
 */
export const listVenueStaffOptions = () =>
  queryOptions({
    queryKey: ["listVenueStaff"],
    queryFn: ({ signal }) => pendingRequest<{ data: StaffMember[] }>("/staff", { signal }),
  });

type SectionResponse = { data: VenueSection };
type TableResponse = { data: VenueTable };

export const createVenueSectionMutation = () => ({
  mutationFn: ({ body }: { body: { name: string } }) =>
    write<SectionResponse>("POST", "/venue/sections", body),
});

export const updateVenueSectionMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: { name: string; version: number } }) =>
    write<SectionResponse>("PATCH", `/venue/sections/${path.id}`, body),
});

/** Every section in its new order. */
export const reorderVenueSectionsMutation = () => ({
  mutationFn: ({ body }: { body: { ids: string[] } }) =>
    write<{ data: VenueSection[] }>("PUT", "/venue/sections/order", body),
});

/** Refused (`conflict`) while the section has tables (EPIC-02/D8). */
export const deleteVenueSectionMutation = () => ({
  mutationFn: ({ path }: IdPath) => write<unknown>("DELETE", `/venue/sections/${path.id}`),
});

export const createVenueTableMutation = () => ({
  mutationFn: ({ body }: { body: VenueTableDetails }) =>
    write<TableResponse>("POST", "/venue/tables", body),
});

/** Moving a table to another section is an edit too. */
export const updateVenueTableMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: VenueTableDetails & { version: number } }) =>
    write<TableResponse>("PATCH", `/venue/tables/${path.id}`, body),
});

/** Refused (`conflict`) with an open bill or a reservation still to come. */
export const deleteVenueTableMutation = () => ({
  mutationFn: ({ path }: IdPath) => write<unknown>("DELETE", `/venue/tables/${path.id}`),
});

/** `null` leaves the table unassigned; anyone but an active waiter is refused (EPIC-02/D9). */
export const assignVenueTableMutation = () => ({
  mutationFn: ({ path, body }: IdPath & { body: { waiterId: string | null; version: number } }) =>
    write<TableResponse>("PUT", `/venue/tables/${path.id}/waiter`, body),
});

/** Gives every table to an active waiter, in blocks of neighbours (EPIC-02/D9). */
export const shareVenueTablesMutation = () => ({
  mutationFn: () => write<{ data: VenueTable[] }>("POST", "/venue/tables/share-evenly"),
});
