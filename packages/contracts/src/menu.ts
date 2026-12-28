import { z } from "zod";

/**
 * The menu catalog (EPIC-02 menu-catalog spec, design.md D1 to D6). Prices
 * are integer santim (1 ETB = 100 santim, ARCH-009 §1); screens parse ETB
 * with `etb()` from `@waldo/shared` before sending. Ids are UUIDs.
 */

/** The largest price one row holds: `MenuServe.price` is a Postgres `integer`. */
export const MAX_PRICE_SANTIM = 2_147_483_647;

const id = z.uuid();
const name = z.string().trim().min(1, "Enter a name").max(100);
const version = z.int().nonnegative();
/** A list of sibling ids in their new order, each once. */
const orderedIds = z
  .array(id)
  .min(1)
  .max(500)
  .refine((ids) => new Set(ids).size === ids.length, "Each id may appear only once");

/** A price in santim: a whole number above zero. */
export const priceSchema = z
  .int("Enter a price in whole santim")
  .positive("Enter a price above zero")
  .max(MAX_PRICE_SANTIM, "Enter a smaller price")
  .meta({ id: "Price", description: "Santim (1 ETB = 100 santim), above zero." });

/** Where an item is prepared, and so whose sold-out grant covers it (D1). */
export const stationSchema = z
  .enum(["bar", "kitchen"], { error: "Choose a station" })
  .meta({ id: "Station" });
export type Station = z.infer<typeof stationSchema>;

/** `manual` is set here; `out_of_stock` belongs to `add-stock` (D4). */
export const soldOutReasonSchema = z.enum(["manual", "out_of_stock"]).meta({ id: "SoldOutReason" });
export type SoldOutReason = z.infer<typeof soldOutReasonSchema>;

const tags = z.array(z.string().trim().min(1).max(30)).max(10);
const description = z.string().trim().max(500);

// ── Categories ───────────────────────────────────────────────────────────

/** A category as the admin menu screen shows it. One level of nesting (D3). */
export const menuCategorySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** The top-level category it sits in; `null` for a top-level one. */
    parentId: z.uuid().nullable(),
    sortOrder: z.int(),
    /** Send it back with an edit, so a change made since loading is not overwritten (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "MenuCategory" });
export type MenuCategoryView = z.infer<typeof menuCategorySchema>;

export const createMenuCategorySchema = z
  .object({ name, parentId: id.nullable().default(null) })
  .meta({ id: "CreateMenuCategory" });
export type CreateMenuCategory = z.infer<typeof createMenuCategorySchema>;

export const updateMenuCategorySchema = z
  .object({ name, parentId: id.nullable(), version })
  .meta({ id: "UpdateMenuCategory" });
export type UpdateMenuCategory = z.infer<typeof updateMenuCategorySchema>;

/** `PUT /menu/categories/order`: the ids of one sibling group, in their new order (D3). */
export const reorderMenuCategoriesSchema = z
  .object({ ids: orderedIds })
  .meta({ id: "ReorderMenuCategories" });
export type ReorderMenuCategories = z.infer<typeof reorderMenuCategoriesSchema>;

// ── Serves ───────────────────────────────────────────────────────────────

/** A way an item is sold, with its own price: "Single 40 ml", "Bottle", "Regular" (D2). */
export const menuServeSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    price: z.int(),
    sortOrder: z.int(),
    /** Set when the serve was retired: it stays on past bills but cannot be ordered. */
    retiredAt: z.iso.datetime({ offset: true }).nullable(),
    version: z.int(),
  })
  .meta({ id: "MenuServe" });
export type MenuServeView = z.infer<typeof menuServeSchema>;

export const menuServeInputSchema = z
  .object({ name, price: priceSchema })
  .meta({ id: "MenuServeInput" });
export type MenuServeInput = z.infer<typeof menuServeInputSchema>;

/** Rename a serve or change its price (audited as `menu.price-changed`). */
export const updateMenuServeSchema = z
  .object({ name, price: priceSchema, version })
  .meta({ id: "UpdateMenuServe" });
export type UpdateMenuServe = z.infer<typeof updateMenuServeSchema>;

export const reorderMenuServesSchema = z
  .object({ ids: orderedIds })
  .meta({ id: "ReorderMenuServes" });
export type ReorderMenuServes = z.infer<typeof reorderMenuServesSchema>;

// ── Items ────────────────────────────────────────────────────────────────

/** An item as the admin menu screen shows it, hidden and retired serves included. */
export const menuItemSchema = z
  .object({
    id: z.uuid(),
    categoryId: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    station: stationSchema,
    tags: z.array(z.string()),
    sortOrder: z.int(),
    /** Set when sold out: still listed, cannot be added to a round (D4). */
    soldOutReason: soldOutReasonSchema.nullable(),
    /** Set when hidden from every menu (D4). */
    hiddenAt: z.iso.datetime({ offset: true }).nullable(),
    serves: z.array(menuServeSchema),
    version: z.int(),
  })
  .meta({ id: "MenuItem" });
export type MenuItemView = z.infer<typeof menuItemSchema>;

const itemFields = {
  categoryId: id,
  name,
  station: stationSchema,
  description: description.optional(),
  tags: tags.default([]),
};

/**
 * Give either `serves`, or only `price`, which creates one serve named
 * "Regular" (D2).
 */
export const createMenuItemSchema = z
  .object({
    ...itemFields,
    price: priceSchema.optional(),
    serves: z.array(menuServeInputSchema).min(1).max(20).optional(),
  })
  .superRefine(({ price, serves }, context) => {
    if (price === undefined && serves === undefined) {
      context.addIssue({ code: "custom", path: ["price"], message: "Enter a price" });
    }
    if (price !== undefined && serves !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["price"],
        message: "Give a price or serves, not both",
      });
    }
    const names = (serves ?? []).map((serve) => serve.name.toLowerCase());
    names.forEach((serveName, index) => {
      if (names.indexOf(serveName) !== index) {
        context.addIssue({
          code: "custom",
          path: ["serves", index, "name"],
          message: "Already listed",
        });
      }
    });
  })
  .meta({ id: "CreateMenuItem" });
export type CreateMenuItem = z.infer<typeof createMenuItemSchema>;

/** Serves and prices are edited through their own routes. */
export const updateMenuItemSchema = z
  .object({ ...itemFields, description: description.nullable(), version })
  .meta({ id: "UpdateMenuItem" });
export type UpdateMenuItem = z.infer<typeof updateMenuItemSchema>;

/** `PUT /menu/items/{id}/sold-out`: true marks it sold out (`manual`), false available. */
export const setMenuItemSoldOutSchema = z
  .object({ soldOut: z.boolean() })
  .meta({ id: "SetMenuItemSoldOut" });
export type SetMenuItemSoldOut = z.infer<typeof setMenuItemSoldOutSchema>;

/** `PUT /menu/items/{id}/hide`: true hides it from every menu, false shows it again. */
export const setMenuItemHiddenSchema = z
  .object({ hidden: z.boolean() })
  .meta({ id: "SetMenuItemHidden" });
export type SetMenuItemHidden = z.infer<typeof setMenuItemHiddenSchema>;

// ── The orderable menu (D5) ──────────────────────────────────────────────

/** A live serve on the orderable menu. */
export const orderableServeSchema = z
  .object({ id: z.uuid(), name: z.string(), price: z.int() })
  .meta({ id: "OrderableServe" });

/** An item every ordering screen lists: not hidden, with its live serves in order. */
export const orderableItemSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    station: stationSchema,
    tags: z.array(z.string()),
    /** Listed but cannot be added. */
    soldOut: z.boolean(),
    serves: z.array(orderableServeSchema),
  })
  .meta({ id: "OrderableItem" });
export type OrderableItem = z.infer<typeof orderableItemSchema>;

const orderableCategoryFields = {
  id: z.uuid(),
  name: z.string(),
  items: z.array(orderableItemSchema),
};

/** `GET /menu`: top-level categories in order, each with its sub-categories (one level). */
export const orderableMenuSchema = z
  .object({
    categories: z.array(
      z.object({
        ...orderableCategoryFields,
        children: z.array(z.object(orderableCategoryFields)),
      }),
    ),
  })
  .meta({ id: "OrderableMenu" });
export type OrderableMenu = z.infer<typeof orderableMenuSchema>;
