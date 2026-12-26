import type { Guard } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import type {
  AssignWaiter,
  CreateDiningTable,
  CreateRole,
  CreateSection,
  CreateStaff,
  DiningTableView,
  ErrorCode,
  FeatureFlagKey,
  FeatureFlagView,
  FieldError,
  RealtimeTopic,
  ReorderSections,
  ResetStaffPassword,
  RoleView,
  SectionView,
  ShareEvenlyResult,
  StaffMember,
  UpdateDiningTable,
  UpdateFeatureFlag,
  UpdateRole,
  UpdateSection,
  UpdateStaff,
} from "@waldo/contracts";
import type { EffectiveFlag } from "@waldo/feature-flags";
import type { TokenIssuer } from "@waldo/realtime";
import { systemClock, type Clock, type Result } from "@waldo/shared";

/** An expected failure from a use case, as the API reports it. */
export interface UseCaseError {
  code: ErrorCode;
  message: string;
  fields?: FieldError[];
}

/**
 * What the API needs from the outside world. The app builds it once from
 * its settings; tests pass fakes. Later epics add the database, Redis and
 * payments here.
 */
export interface ApiDeps {
  clock: Clock;
  /**
   * Answers every `/api/auth/*` request: sign-in, sign-out, sessions and
   * changing one's own password. The app passes its Better Auth
   * `auth.handler`. Without it, those paths answer `not_found`.
   */
  authHandler?: (request: Request) => Promise<Response>;
  /** Authenticates and authorizes `/api/v1` requests (`@waldo/authz`). */
  guard?: Guard<StaffActor, PermissionKey>;
  featureFlags?: {
    /** Every declared flag, evaluated for one person (`@waldo/feature-flags`). */
    effective(actor: StaffActor): Promise<EffectiveFlag[]>;
    list(actor: StaffActor): Promise<FeatureFlagView[]>;
    update(
      actor: StaffActor,
      key: FeatureFlagKey,
      input: UpdateFeatureFlag,
      headers: Headers,
    ): Promise<Result<FeatureFlagView, UseCaseError>>;
  };
  /**
   * Live updates (FEATURE-0106): issues the browser's listen-only tokens.
   * Without it, `/api/realtime/token` answers `unavailable`.
   */
  realtime?: {
    tokens: TokenIssuer<RealtimeTopic>;
    /**
     * The event stream for a signed token, when the transport is Server-Sent
     * Events; without it `/api/realtime/stream` answers `unavailable`.
     */
    stream?: (token: string | null, signal: AbortSignal) => Promise<Response>;
  };
  /**
   * Roles (FEATURE-0109). Each call checks `staff.role.manage` and the role
   * rules itself; `headers` are the request's, for the audit entry.
   */
  roles?: {
    list(actor: StaffActor): Promise<RoleView[]>;
    create(
      actor: StaffActor,
      input: CreateRole,
      headers: Headers,
    ): Promise<Result<RoleView, UseCaseError>>;
    update(
      actor: StaffActor,
      key: string,
      input: UpdateRole,
      headers: Headers,
    ): Promise<Result<RoleView, UseCaseError>>;
    remove(
      actor: StaffActor,
      key: string,
      headers: Headers,
    ): Promise<Result<RoleView, UseCaseError>>;
  };
  /**
   * Staff accounts (FEATURE-0104). Each call checks the permission and the
   * staff rules itself; `headers` are the request's, for the audit entry.
   */
  staff?: {
    list(actor: StaffActor): Promise<StaffMember[]>;
    create(
      actor: StaffActor,
      input: CreateStaff,
      headers: Headers,
    ): Promise<Result<StaffMember, UseCaseError>>;
    update(
      actor: StaffActor,
      id: string,
      input: UpdateStaff,
      headers: Headers,
    ): Promise<Result<StaffMember, UseCaseError>>;
    deactivate(
      actor: StaffActor,
      id: string,
      headers: Headers,
    ): Promise<Result<StaffMember, UseCaseError>>;
    reactivate(
      actor: StaffActor,
      id: string,
      headers: Headers,
    ): Promise<Result<StaffMember, UseCaseError>>;
    resetPassword(
      actor: StaffActor,
      id: string,
      input: ResetStaffPassword,
      headers: Headers,
    ): Promise<Result<StaffMember, UseCaseError>>;
  };
  /**
   * Sections, tables (FEATURE-0206) and waiter assignment (FEATURE-0207).
   * Each call checks its permission itself; `headers` are the request's, for the audit
   * entry.
   */
  venue?: {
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
  };
}

export const defaultDeps: ApiDeps = { clock: systemClock };
