import type { StaffActor } from "@waldo/capabilities";
import type {
  AssignWaiter,
  CreateDiningTable,
  CreateSection,
  DiningTableView,
  ReorderSections,
  SectionView,
  ShareEvenlyResult,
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
}
