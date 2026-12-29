import type { StaffActor } from "@waldo/capabilities";
import type {
  CountStock,
  CreateStockItem,
  ReceiveStock,
  RecipeList,
  RecipeQuery,
  ServingsLeft,
  SetRecipe,
  StockItemList,
  StockItemListQuery,
  StockItemVersion,
  StockItemView,
  StockMovementPage,
  StockMovementQuery,
  UpdateStockItem,
  WasteStock,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/*
 * Bar and kitchen stock (EPIC-09), one group per lane so each is built and
 * wired on its own. Each call checks its permission itself (DEC-0017,
 * D10), as the route's middleware already did, the scoped two with the
 * item's station; `headers` are the request's, for the audit entries. A
 * group the app leaves out answers `unavailable`. Changing a signature here
 * is a shared edit: tell the coordinator.
 */

/** Stock items (FEATURE-0902; D12, D14). */
export interface StockItemDeps {
  /** `stock.item.view` in each station listed; 403 `out-of-scope` for a station not held. */
  list(
    actor: StaffActor,
    query: StockItemListQuery,
    headers: Headers,
  ): Promise<Result<StockItemList, UseCaseError>>;
  /** `stock.item.view` in the item's station; `not_found` for an unknown id. */
  get(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.item.manage`; writes `stock.item-created`. */
  create(
    actor: StaffActor,
    input: CreateStockItem,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.item.manage`, version-checked; writes `stock.item-changed`. */
  update(
    actor: StaffActor,
    id: string,
    input: UpdateStockItem,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.item.manage`; refused while a live serve's recipe uses it. */
  archive(
    actor: StaffActor,
    id: string,
    input: StockItemVersion,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.item.manage`. */
  restore(
    actor: StaffActor,
    id: string,
    input: StockItemVersion,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
}

/** Recipes per serve (FEATURE-0903; D9). */
export interface StockRecipeDeps {
  /** `stock.recipe.manage`: each live serve of the item with its recipe. */
  list(
    actor: StaffActor,
    query: RecipeQuery,
    headers: Headers,
  ): Promise<Result<RecipeList, UseCaseError>>;
  /** `stock.recipe.manage`; replaces the serve's recipe and bumps its version. */
  set(
    actor: StaffActor,
    serveId: string,
    input: SetRecipe,
    headers: Headers,
  ): Promise<Result<RecipeList, UseCaseError>>;
}

/** Servings left (FEATURE-0904; D4). */
export interface StockServingsDeps {
  /** `menu.item.view`: every tracked live serve of a shown item; `tracking: false` while off. */
  servingsLeft(actor: StaffActor, headers: Headers): Promise<Result<ServingsLeft, UseCaseError>>;
}

/** Deliveries, waste and counts (FEATURE-0905; D13). Each answers the item view. */
export interface StockMovementDeps {
  /** `stock.delivery.receive`; writes `stock.received`. */
  receive(
    actor: StaffActor,
    id: string,
    input: ReceiveStock,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.waste.record` in the item's station; writes `stock.wasted`. */
  waste(
    actor: StaffActor,
    id: string,
    input: WasteStock,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
  /** `stock.count.record`; writes `stock.count-corrected` when the count differs. */
  count(
    actor: StaffActor,
    id: string,
    input: CountStock,
    headers: Headers,
  ): Promise<Result<StockItemView, UseCaseError>>;
}

/** The item's history (FEATURE-0906; D14). */
export interface StockHistoryDeps {
  /** `stock.item.view` in the item's station; 50 a page, newest first. */
  movements(
    actor: StaffActor,
    id: string,
    query: StockMovementQuery,
    headers: Headers,
  ): Promise<Result<StockMovementPage, UseCaseError>>;
}

/** The stock module's groups (EPIC-09/D1), one per lane. */
export interface StockModuleDeps {
  items?: StockItemDeps;
  recipes?: StockRecipeDeps;
  servings?: StockServingsDeps;
  movements?: StockMovementDeps;
  history?: StockHistoryDeps;
}
