import type { VenueModuleDeps } from "@waldo/api";
import {
  addSection,
  assignWaiter,
  createTable,
  listSections,
  listTables,
  removeSection,
  removeTable,
  renameSection,
  reorderSections,
  shareTablesEvenly,
  updateTable,
} from "@waldo/core/venue";
import { qrCodes } from "@/server/api/venue/qr-codes";
import { contextFor } from "@/server/context";

/**
 * The venue module's use cases for `@waldo/api` (EPIC-11/D5). The tables'
 * QR codes are wired in `venue/qr-codes.ts` (FEATURE-0806).
 */
export const venue: VenueModuleDeps = {
  listSections: (actor) => listSections(contextFor(actor)),
  addSection: (actor, input, headers) => addSection(contextFor(actor, headers), input),
  renameSection: (actor, id, input, headers) =>
    renameSection(contextFor(actor, headers), id, input),
  reorderSections: (actor, input, headers) => reorderSections(contextFor(actor, headers), input),
  removeSection: (actor, id, headers) => removeSection(contextFor(actor, headers), id),
  listTables: (actor) => listTables(contextFor(actor)),
  createTable: (actor, input, headers) => createTable(contextFor(actor, headers), input),
  updateTable: (actor, id, input, headers) => updateTable(contextFor(actor, headers), id, input),
  removeTable: (actor, id, headers) => removeTable(contextFor(actor, headers), id),
  assignWaiter: (actor, id, input, headers) => assignWaiter(contextFor(actor, headers), id, input),
  shareEvenly: (actor, headers) => shareTablesEvenly(contextFor(actor, headers)),
  qrCodes,
};
