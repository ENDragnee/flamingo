import type { StaffActor } from "@waldo/capabilities";
import type {
  AssignWaiter,
  CreateDiningTable,
  CreateSection,
  DiningTableView,
  ReorderSections,
  ReplaceTableQrCode,
  SectionView,
  ShareEvenlyResult,
  TableQrCode,
  UpdateDiningTable,
  UpdateSection,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Sections, tables (FEATURE-0206) and waiter assignment (FEATURE-0207).
 * Each call checks its permission itself; `headers` are the request's, for the audit
 * entry.
 */
export interface VenueModuleDeps {
  listSections(actor: StaffActor): Promise<SectionView[]>;
  addSection(
    actor: StaffActor,
    input: CreateSection,
    headers: Headers,
  ): Promise<Result<SectionView, UseCaseError>>;
  renameSection(
    actor: StaffActor,
    id: string,
    input: UpdateSection,
    headers: Headers,
  ): Promise<Result<SectionView, UseCaseError>>;
  reorderSections(
    actor: StaffActor,
    input: ReorderSections,
    headers: Headers,
  ): Promise<Result<SectionView[], UseCaseError>>;
  removeSection(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<SectionView, UseCaseError>>;
  listTables(actor: StaffActor): Promise<DiningTableView[]>;
  createTable(
    actor: StaffActor,
    input: CreateDiningTable,
    headers: Headers,
  ): Promise<Result<DiningTableView, UseCaseError>>;
  updateTable(
    actor: StaffActor,
    id: string,
    input: UpdateDiningTable,
    headers: Headers,
  ): Promise<Result<DiningTableView, UseCaseError>>;
  removeTable(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<DiningTableView, UseCaseError>>;
  /** FEATURE-0207: each checks `venue.table.assign` itself. */
  assignWaiter(
    actor: StaffActor,
    id: string,
    input: AssignWaiter,
    headers: Headers,
  ): Promise<Result<DiningTableView, UseCaseError>>;
  shareEvenly(
    actor: StaffActor,
    headers: Headers,
  ): Promise<Result<ShareEvenlyResult, UseCaseError>>;
  /** FEATURE-0806: the tables' QR codes. Its routes answer `unavailable` without it. */
  qrCodes?: VenueQrCodeDeps;
}

/**
 * The tables' QR codes (FEATURE-0806; EPIC-08/D19), both on
 * `venue.table.manage`. Only its holders ever see a code. Changing a
 * signature here is a shared edit: tell the coordinator.
 */
export interface VenueQrCodeDeps {
  /** Every live table's link, ordered as the tables list. */
  list(actor: StaffActor, headers: Headers): Promise<Result<TableQrCode[], UseCaseError>>;
  /**
   * A new code for a live table, version-checked (a removed one is
   * `not_found`); writes `venue.table-qr-replaced` without the code and
   * signals `venue.changed`.
   */
  replace(
    actor: StaffActor,
    id: string,
    input: ReplaceTableQrCode,
    headers: Headers,
  ): Promise<Result<TableQrCode, UseCaseError>>;
}
