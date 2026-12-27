import type { StaffActor } from "@waldo/capabilities";
import type {
  CreateMenuCategory,
  CreateMenuItem,
  MenuCategoryView,
  MenuItemView,
  MenuServeInput,
  OrderableMenu,
  ReorderMenuCategories,
  ReorderMenuServes,
  SetMenuItemHidden,
  SetMenuItemSoldOut,
  UpdateMenuCategory,
  UpdateMenuItem,
  UpdateMenuServe,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * The menu catalog (EPIC-02). Each call checks its permission and the menu
 * rules itself; `headers` are the request's, for the audit entry.
 */
export interface MenuModuleDeps {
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
}
