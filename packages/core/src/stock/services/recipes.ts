import type { AuditJson } from "@waldo/audit";
import type { RecipeList, RecipeQuery, SetRecipe } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { bumpServeVersion, lockServeForRecipe } from "../../menu";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { recipeErrors, type RecipeStockItem } from "../domain/recipe";
import { servingsLeft } from "../domain/servings";
import {
  recipeItem,
  replaceComponents,
  serveComponents,
  type RecipeComponentRow,
  type RecipeItemRow,
} from "../repositories/recipes";
import { lockItems } from "../repositories/shared";
import { workOutSoldOut } from "./ledger";
import {
  fieldsRefusal,
  MANAGE_RECIPES,
  SERVE_NOT_FOUND,
  SERVE_RETIRED,
  stockChanged,
  type StockCtx,
} from "./shared";

/**
 * Recipes per serve (FEATURE-0903; EPIC-09/D9): what one serve of a menu
 * item uses of stock. A serve with no recipe is not tracked. Admin only
 * (`stock.recipe.manage`, D10). A save applies forward only: movements
 * store amounts, never a recipe, so tickets already ready keep what they
 * used (spec "Pour size changed mid-shift").
 */

const ITEM_NOT_FOUND: DomainError = { code: "not_found", message: "No such menu item" };

/**
 * Each live serve of the menu item, in the menu's order, with its recipe,
 * its servings left (D4; `null` for an untracked serve) and its version,
 * which a save sends back (DEC-0020).
 */
export async function listRecipes(
  ctx: StockCtx,
  query: RecipeQuery,
): Promise<Result<RecipeList, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_RECIPES);
  if (!isUuid(query.itemId)) return err(ITEM_NOT_FOUND);
  const item = await recipeItem(ctx.db, query.itemId);
  if (!item) return err(ITEM_NOT_FOUND);
  return ok(toRecipeList(item));
}

/**
 * Replaces the serve's recipe (D9); an empty list makes it untracked. In
 * one transaction: locks the stock items named, before and after, in `id`
 * order, then the serve through `menu` (its item, then it: D1's order);
 * refuses an unknown serve (`not_found`), a retired one (`serve_retired`)
 * and an old version (`record_changed`); refuses a component that is unknown, archived, of the other
 * station or there twice (`validation` on `components.{n}.stockItemId`).
 * Then replaces the rows, bumps the serve's version through `menu`, writes
 * `menu.recipe-changed` when the recipe changed (D18), works the item's
 * sold out out again while stock is tracked (D5), and signals
 * `stock.changed` for every stock item named before or after, on its
 * station, `floor` and `cashier` (D17). Nothing is written before a refusal.
 * Answers the item's recipes as saved.
 */
export async function setRecipe(
  ctx: StockCtx,
  serveId: string,
  input: SetRecipe,
): Promise<Result<RecipeList, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_RECIPES);
  if (!isUuid(serveId)) return err(SERVE_NOT_FOUND);
  // Read before the transaction: the flag may need a connection of its own,
  // which must not be waited for while the stock items are locked.
  const tracking = await ctx.stockTracking();

  return withTx(ctx.db, async (tx): Promise<Result<RecipeList, DomainError>> => {
    // D1's lock order, the ledger's and `retireServe`'s too: the stock items
    // (named before and after), then the menu item, then the serve. The
    // recipe is read before the serve is locked; a save that changed it in
    // between also changed the version, and is refused as such.
    const seen = await serveComponents(tx, serveId);
    const items = await lockItems(tx, [
      ...seen.map((component) => component.stockItemId),
      ...input.components.map((component) => component.stockItemId),
    ]);
    const serve = await lockServeForRecipe(tx, serveId);
    if (!serve) return err(SERVE_NOT_FOUND);
    if (serve.retiredAt !== null) return err(SERVE_RETIRED);
    if (serve.version !== input.version) return err(RECORD_CHANGED);
    const before = await serveComponents(tx, serveId);
    if (!sameRecipe(seen, before)) return err(RECORD_CHANGED);

    const found = new Map<string, RecipeStockItem>(items.map((item) => [item.id, item]));
    const errors = recipeErrors(serve.item.station, input.components, found);
    if (errors.length > 0) return err(fieldsRefusal(errors));

    await replaceComponents(tx, serveId, input.components);
    const bumped = await bumpServeVersion(tx, serveId, input.version);
    // The serve is locked and its version was checked above, so this holds;
    // a refusal here would keep the replaced rows, so it throws instead.
    if (!bumped.ok) throw new Error(`Serve ${serveId} changed while locked`);

    const after = await serveComponents(tx, serveId);
    if (!sameRecipe(before, after)) {
      await ctx.audit.inTransaction(tx, {
        action: "menu.recipe-changed",
        target: { type: "menu-item", id: serve.item.id, label: serve.item.name },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: recipeSnapshot(serve.name, before),
        after: recipeSnapshot(serve.name, after),
        metadata: { serveId },
        request: ctx.request,
      });
    }

    if (tracking) {
      await workOutSoldOut(ctx, tx, { menuItemIds: [serve.item.id] }, "recipe");
    }
    for (const item of items) stockChanged(ctx, item, true);

    const saved = await recipeItem(tx, serve.item.id);
    return ok(toRecipeList(saved!));
  });
}

function toRecipeList(item: RecipeItemRow): RecipeList {
  return {
    item: { id: item.id, name: item.name, station: item.station },
    serves: item.serves.map((serve) => ({
      serveId: serve.id,
      name: serve.name,
      components: serve.components.map((component) => ({
        stockItemId: component.stockItemId,
        name: component.name,
        unit: component.unit,
        archived: component.archivedAt !== null,
        quantity: component.quantity,
      })),
      left: servingsLeft(serve.components),
      version: serve.version,
    })),
  };
}

/** What the audit log keeps of a recipe: the serve and each stock item's amount. */
function recipeSnapshot(serve: string, components: readonly RecipeComponentRow[]): AuditJson {
  return {
    serve,
    components: components.map(({ stockItemId, name, quantity, unit }) => ({
      stockItemId,
      name,
      quantity,
      unit,
    })),
  };
}

function sameRecipe(
  before: readonly RecipeComponentRow[],
  after: readonly RecipeComponentRow[],
): boolean {
  const key = (components: readonly RecipeComponentRow[]) =>
    components
      .map(({ stockItemId, quantity }) => `${stockItemId}:${quantity}`)
      .sort()
      .join(",");
  return key(before) === key(after);
}
