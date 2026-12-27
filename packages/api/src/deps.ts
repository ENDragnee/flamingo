import type { Guard } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import type {
  CreateMenuCategory,
  CreateMenuItem,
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
  GuestCallResult,
  NotificationView,
  TableCallView,
  MenuCategoryView,
  MenuItemView,
  MenuServeInput,
  OrderableMenu,
  RealtimeTopic,
  ReorderMenuCategories,
  ReorderMenuServes,
  SetMenuItemHidden,
  SetMenuItemSoldOut,
  ReorderSections,
  ResetStaffPassword,
  RoleView,
  SectionView,
  ShareEvenlyResult,
  StaffMember,
  UpdateDiningTable,
  UpdateFeatureFlag,
  UpdateMenuCategory,
  UpdateMenuItem,
  UpdateMenuServe,
  UpdateRole,
  UpdateSection,
  UpdateStaff,
} from "@waldo/contracts";
import type { EffectiveFlag } from "@waldo/feature-flags";
import type { TokenIssuer } from "@waldo/realtime";
import { systemClock, type Clock, type Result } from "@waldo/shared";
import type { BillingDeps } from "./billing-deps";
import type { IdempotencyStore } from "./middleware/idempotency";
import type { ServiceDeps } from "./service-deps";

/** An expected failure from a use case, as the API reports it. */
export interface UseCaseError {
  code: ErrorCode;
  message: string;
  fields?: FieldError[];
  /** Sent as the error's `details`, next to `fields`. */
  details?: Readonly<Record<string, unknown>>;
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
  /**
   * Stored answers for routes that use `idempotent()` (EPIC-03/D9,
   * DEC-0036). Without it, those routes ignore `Idempotency-Key`.
   */
  idempotency?: IdempotencyStore;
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
   * The menu catalog (EPIC-02). Each call checks its permission and the menu
   * rules itself; `headers` are the request's, for the audit entry.
   */
  menu?: {
    /** The orderable menu (`menu.item.view`), for every ordering and station screen. */
    listOrderable(actor: StaffActor): Promise<OrderableMenu>;
    listCategories(actor: StaffActor): Promise<MenuCategoryView[]>;
    createCategory(
      actor: StaffActor,
      input: CreateMenuCategory,
      headers: Headers,
    ): Promise<Result<MenuCategoryView, UseCaseError>>;
    updateCategory(
      actor: StaffActor,
      id: string,
      input: UpdateMenuCategory,
      headers: Headers,
    ): Promise<Result<MenuCategoryView, UseCaseError>>;
    reorderCategories(
      actor: StaffActor,
      input: ReorderMenuCategories,
      headers: Headers,
    ): Promise<Result<MenuCategoryView[], UseCaseError>>;
    listItems(actor: StaffActor): Promise<MenuItemView[]>;
    createItem(
      actor: StaffActor,
      input: CreateMenuItem,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    updateItem(
      actor: StaffActor,
      id: string,
      input: UpdateMenuItem,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    addServe(
      actor: StaffActor,
      itemId: string,
      input: MenuServeInput,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    updateServe(
      actor: StaffActor,
      itemId: string,
      serveId: string,
      input: UpdateMenuServe,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    reorderServes(
      actor: StaffActor,
      itemId: string,
      input: ReorderMenuServes,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    retireServe(
      actor: StaffActor,
      itemId: string,
      serveId: string,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    /** Checks `menu.item.mark-sold-out` in the scope of the item's station itself. */
    setSoldOut(
      actor: StaffActor,
      id: string,
      input: SetMenuItemSoldOut,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    setHidden(
      actor: StaffActor,
      id: string,
      input: SetMenuItemHidden,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
    deleteItem(
      actor: StaffActor,
      id: string,
      headers: Headers,
    ): Promise<Result<MenuItemView, UseCaseError>>;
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
  /** Table service (EPIC-03): the business day, bills, rounds, tickets and the floor. */
  service?: ServiceDeps;
  /** Bill payment (EPIC-04): payments, splits, adjustments, void and the day close. */
  billing?: BillingDeps;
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
  /**
   * Notifications (FEATURE-0307): the caller's own inbox, so no permission
   * is checked; `headers` are the request's.
   */
  notifications?: {
    list(actor: StaffActor): Promise<NotificationView[]>;
    dismiss(
      actor: StaffActor,
      id: string,
      headers: Headers,
    ): Promise<Result<NotificationView, UseCaseError>>;
  };
  /**
   * Guest calls (FEATURE-0307, EPIC-03/D7). `list` and `attend` check
   * `service.call.attend` themselves; `guestCall` is the public, signed-out
   * call from a table's QR page.
   */
  calls?: {
    list(actor: StaffActor): Promise<TableCallView[]>;
    attend(
      actor: StaffActor,
      id: string,
      headers: Headers,
    ): Promise<Result<TableCallView, UseCaseError>>;
    guestCall(qrCode: string, headers: Headers): Promise<Result<GuestCallResult, UseCaseError>>;
  };
  /**
   * Provider webhooks (`POST /api/webhooks/payments/{provider}`, EPIC-04/D8):
   * public, authenticated by the provider's signature. `headers` are
   * lowercase; `rawBody` is the body exactly as sent, which the signature
   * covers. Without it, the route answers `unavailable`.
   */
  webhooks?: {
    payments(
      provider: "chapa" | "yagoutpay" | "simulated",
      raw: { headers: Readonly<Record<string, string>>; rawBody: Uint8Array },
    ): Promise<Result<Record<string, unknown>, UseCaseError>>;
  };
  /**
   * Counts one request of `subject` (an IP address) against the app's
   * budget for `bucket`, such as `guest-call`. The app sets each bucket's
   * window and limit. Routes that need it answer `unavailable` without it.
   */
  rateLimit?: (bucket: string, subject: string) => Promise<RateLimitVerdict>;
  /**
   * Scheduled jobs (ARCH-006 §6), run by `/api/cron/{job}` for a caller with
   * `Authorization: Bearer <secret>`. Each job is idempotent and returns what
   * it did. Without a secret, every job answers `unavailable`.
   */
  cron?: {
    secret: string | undefined;
    jobs: Readonly<Record<string, () => Promise<Record<string, unknown>>>>;
  };
}

/** What `ApiDeps.rateLimit` decided for one request. */
export interface RateLimitVerdict {
  allowed: boolean;
  /** When the caller may try again, in milliseconds. */
  resetAfterMs: number;
}

export const defaultDeps: ApiDeps = { clock: systemClock };
