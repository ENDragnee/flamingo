/**
 * The `stock` module (EPIC-09/D1): the bar's and the kitchen's stock items,
 * the ledger of their movements, recipes per serve and servings left. It
 * owns `StockItem`, `StockMovement` and `ServeComponent`. Its use cases
 * arrive lane by lane, each from its own file in `services/`, with one
 * export line here. It calls `menu`, `settings` and `staff` through their
 * `index.ts`; no module imports `stock`: `service` reaches it only through
 * the hooks `createCore()` wires (D2).
 */
/** Stock items (FEATURE-0902; D12, D14): the list, one item, add, edit, archive and restore. */
export {
  archiveStockItem,
  createStockItem,
  getStockItem,
  listStockItems,
  restoreStockItem,
  updateStockItem,
} from "./services/items";

export { listRecipes, setRecipe } from "./services/recipes"; // FEATURE-0903: recipes (D9)

/** Stock use by tickets and servings left (FEATURE-0904; D2 to D4): `createCore()` wires them. */
export { useForTicket, type UseForTicket } from "./services/usage";
export { servingsLeftFor, servingsLeftHook, type ServingsLeftHook } from "./services/servings";

/** Deliveries, waste and counts (FEATURE-0905; D11, D13, D18). */
export { countStock, receiveStock, wasteStock } from "./services/movements";

/** The item's history (FEATURE-0906; D14). */
export { stockHistory } from "./services/history";

/** The `stock-sync` job (FEATURE-0907; D5, D19): the app registers it with the scheduler. */
export { syncStock, type StockSyncCtx, type StockSyncResult } from "./services/sync";

/** The ledger, the one writer of `onHand` (D1, D5, D8, D17). */
export {
  applyMovements,
  workOutSoldOut,
  type LedgerCtx,
  type MovedStockItem,
  type NewMovement,
} from "./services/ledger";

/** Shared by the lanes' use cases and by the app's wiring (D10, D14, D15, D17, D18). */
export {
  ARCHIVED,
  assertAnyStation,
  BAD_CURSOR,
  COUNT_REASON,
  fieldRefusal,
  fieldsRefusal,
  IN_USE,
  inRecipes,
  MANAGE_RECIPES,
  MANAGE_STOCK,
  movedSinceRead,
  nameTaken,
  NO_FACTS,
  noPackSize,
  RECEIVE_STOCK,
  RECORD_COUNT,
  RECORD_WASTE,
  recordStock,
  SERVE_NOT_FOUND,
  SERVE_RETIRED,
  STOCK_ITEM_NOT_FOUND,
  STOCK_STATIONS,
  stationsFor,
  stockChanged,
  stockConflict,
  toItemView,
  VIEW_MENU,
  VIEW_STOCK,
  type StockCtx,
  type StockItemFacts,
  type StockTracking,
} from "./services/shared";

/** The domain (D3 to D9, D11 to D14, D17), pure. */
export {
  amountFor,
  perServing,
  ticketUse,
  type UseComponent,
  type UseLine,
} from "./domain/amounts";
export { decodeStockCursor, encodeStockCursor, type StockCursorKey } from "./domain/cursor";
export { stockDayLabel } from "./domain/day";
export {
  changedFields,
  changesStationOrUnit,
  inRecipesMessage,
  nameTakenMessage,
  type StockItemFields,
} from "./domain/item";
export { countNeeded, isLow, lowStockCrossing } from "./domain/low-stock";
export { formatAmount, lowStockTitle, soldOutReason, stockItemHref } from "./domain/notice";
export { packsOf } from "./domain/packs";
export { toUnits } from "./domain/quantity";
export { recipeErrors, type RecipeStockItem } from "./domain/recipe";
export { servingsLeft, type ServingComponent } from "./domain/servings";
export { soldOutChange, soldOutVerdict, type StockVerdict } from "./domain/sold-out";

export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
