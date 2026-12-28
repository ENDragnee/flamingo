import type { StaffActor } from "@waldo/capabilities";
import type {
  CreateRole,
  CreateStaff,
  ResetStaffPassword,
  RoleView,
  StaffMember,
  UpdateRole,
  UpdateStaff,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Staff accounts (FEATURE-0104). Each call checks the permission and the
 * staff rules itself; `headers` are the request's, for the audit entry.
 */
export interface StaffAccountDeps {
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
}

/**
 * Roles (FEATURE-0109). Each call checks `staff.role.manage` and the role
 * rules itself; `headers` are the request's, for the audit entry.
 */
export interface RoleDeps {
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
  remove(actor: StaffActor, key: string, headers: Headers): Promise<Result<RoleView, UseCaseError>>;
}

/**
 * The staff module's use cases (EPIC-01): accounts and roles. Each group is
 * optional; its routes answer `unavailable` without it.
 */
export interface StaffModuleDeps {
  staff?: StaffAccountDeps;
  roles?: RoleDeps;
}
