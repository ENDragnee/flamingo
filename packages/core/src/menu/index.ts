export {
  addCategory,
  listCategories,
  reorderCategories,
  updateCategory,
} from "./services/categories";
export { deleteItem, setHidden, setSoldOut } from "./services/availability";
export { addItem, listItems, REGULAR_SERVE, updateItem } from "./services/items";
export { addServe, reorderServes, retireServe, updateServe } from "./services/serves";
export { listOrderable, type OrderableMenuCache } from "./services/orderable-menu";
export { MENU_TOPICS } from "./services/signals";
export { isWholeSiblingGroup, nestingError, type NestingFacts } from "./domain/category-rules";

export { publicMenu } from "./services/public-menu";

/** For `stock`'s use cases and job, inside their transaction (EPIC-09/D5, D9). */
export {
  bumpServeVersion,
  lockServeForRecipe,
  setStockSoldOut,
  STOCK_ACTOR_LABEL,
  type RecipeServeRow,
  type StockSoldOutChange,
  type StockSoldOutCtx,
} from "./services/stock";

export type { CacheInvalidation, CachedData, Ctx, DomainError } from "../context";
