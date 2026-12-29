import { z } from "zod";
import { stationSchema } from "./menu";

/**
 * Bar and kitchen stock (EPIC-09 stock-control and stock-usage specs,
 * design.md D4 to D15): stock items, deliveries, waste, counts, the item
 * history, recipes per serve and servings left. Amounts are whole base
 * units (`ml`, `g` or `piece`); a pack is `packSize` of them.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const version = z.int().nonnegative();
const person = z.object({ id: z.uuid(), name: z.string() });

/** The history's page size, with no other (D14). */
export const STOCK_PAGE_SIZE = 50;
/** A stock item's name, at most (D12, `stock_item_texts`). */
export const MAX_STOCK_NAME = 80;
/** A stock item's category, at most (D12, `stock_item_texts`). */
export const MAX_STOCK_CATEGORY = 40;
/** A pack's name, at most (D12, `stock_item_pack`). */
export const MAX_PACK_LABEL = 30;
/** A pack's size in base units, at most (D12). */
export const MAX_PACK_SIZE = 1_000_000;
/** The low-stock level in base units, at most (D12). */
export const MAX_LOW_AT = 100_000_000;
/** The extra loss on every use, as a percentage, at most (D12, `stock_item_levels`). */
export const MAX_LOSS_PERCENT = 50;
/** A delivery or waste in packs, at most (D13). */
export const MAX_PACKS = 100_000;
/** A delivery, waste or count in base units, at most (D13). */
export const MAX_UNITS = 100_000_000;
/** A movement's reason or note, at most (D13, `stock_movement_reason_length`). */
export const MAX_STOCK_REASON = 200;
/** One recipe component's amount in base units, at most (D9, `serve_component_max`). */
export const MAX_RECIPE_QUANTITY = 100_000;
/** The stock items in one recipe, at most (D9). */
export const MAX_RECIPE_COMPONENTS = 20;

/**
 * Every message a person reads from the stock module (D4, D9, D11 to D17).
 * The schemas and the use cases both use them, so the browser's check and
 * the server's answer agree. `{unit}`, `{name}` and the others are filled
 * with `fillStockMessage`.
 */
export const STOCK_MESSAGES = {
  // D12: the item form.
  nameMissing: "Enter a name",
  nameTooLong: "Keep the name under 80 characters",
  station: "Choose the bar or the kitchen",
  categoryTooLong: "Keep the category under 40 characters",
  unit: "Choose ml, g or piece",
  packTogether: "Enter the pack's size and name together",
  packSize: "A pack holds at least 1 {unit}",
  packLabelTooLong: "Keep the pack's name under 30 characters",
  lowAt: "Enter the low-stock level as a whole number of {unit}",
  lossPercent: "Loss is a percentage from 0 to 50",
  nameTaken: "There is already a stock item named {name}",
  nameTakenArchived:
    "There is already a stock item named {name}. It is archived: restore it instead",
  inUse: "The station and unit cannot change once the item has stock or is in a recipe",
  inRecipes: "Remove it from these recipes first: {serves}",
  archived: "This stock item is archived",
  // D13: deliveries, waste and counts.
  amountIn: "Choose units or packs",
  packsQuantity: "Enter a whole number of packs from 1 to 100,000",
  unitsQuantity: "Enter a whole number from 1 to 100,000,000",
  noPackSize: "This item has no pack size: enter the amount in {unit}",
  noteTooLong: "Keep the note under 200 characters",
  wasteReason: "Enter why it was wasted",
  reasonTooLong: "Keep the reason under 200 characters",
  counted: "Enter the amount counted as a whole number from 0 to 100,000,000",
  onHandSeen: "Send the amount on hand the count started from",
  countReason: "Enter why the count differs",
  movedSinceRead: "Stock moved while you counted: it is now {onHand}. Save your count anyway?",
  // D14: reading.
  notFound: "No such stock item",
  badCursor: "This link to a page is no longer valid",
  kinds: "Choose receive, consume, waste, count_adjust or reverse",
  archivedQuery: "Choose true or false",
  // D11: the screen's day.
  dayClosed: "{date}, day closed",
  // D9: recipes.
  serveNotFound: "No such serve",
  serveRetired: "This serve is retired, so its recipe cannot change",
  componentItem: "Choose a stock item from the list",
  componentArchived: "{name} is archived",
  componentBarStock: "{name} is bar stock; a kitchen dish can only use kitchen stock",
  componentKitchenStock: "{name} is kitchen stock; a bar drink can only use bar stock",
  componentTwice: "{name} is already in the recipe",
  componentQuantity: "Enter the amount as a whole number from 1 to 100,000",
  tooManyComponents: "A recipe has at most 20 stock items",
  // D4: servings left, refused in `service`.
  noneLeft: "{item}, {serve}: none left in stock",
  // D17: the low-stock notification.
  lowStockTitle: "Low stock: {name}, {left} left",
  // D18: the automatic sold out's audit entries.
  stockRanOut: "Stock ran out: {names}",
  stockIsBack: "Stock is back: {names}",
  trackingOff: "Stock tracking switched off",
  actorLabel: "Stock",
  // D22: the screen's warning.
  neverCounted:
    "{n} items have never been counted. Enter opening counts before switching stock tracking on.",
} as const;
export type StockMessage = keyof typeof STOCK_MESSAGES;

/** `STOCK_MESSAGES[key]` with each `{name}` replaced by `values.name`. */
export function fillStockMessage(
  key: StockMessage,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return STOCK_MESSAGES[key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
}

/** `details.reason` of every `conflict` the stock use cases give (D15). */
export const STOCK_CONFLICT_REASONS = [
  /** Another item has the name; `details.archived` says whether it is archived. */
  "name_taken",
  /** The station or unit changed while the item has a movement or a recipe. */
  "in_use",
  /** Archive while a live serve's recipe uses it; `details.serves` names them. */
  "in_recipes",
  /** A movement, or an edit, on an archived item. */
  "archived",
  /** The count's item moved since it was read; `details.onHand` is the amount now. */
  "moved_since_read",
  /** A recipe on a retired serve. */
  "serve_retired",
  /** A serve with none left added to a draft (in `service`, D4). */
  "none_left",
] as const;
export type StockConflictReason = (typeof STOCK_CONFLICT_REASONS)[number];

export const stockUnitSchema = z.enum(["ml", "g", "piece"], STOCK_MESSAGES.unit).meta({
  id: "StockUnit",
});
export type StockUnit = z.infer<typeof stockUnitSchema>;

export const STOCK_MOVEMENT_KINDS = [
  "receive",
  "consume",
  "waste",
  "count_adjust",
  "reverse",
] as const;
export const stockMovementKindSchema = z.enum(STOCK_MOVEMENT_KINDS).meta({
  id: "StockMovementKind",
});
export type StockMovementKind = z.infer<typeof stockMovementKindSchema>;

const stockStation = z.enum(["bar", "kitchen"], STOCK_MESSAGES.station);

/** A percentage with at most two decimals, as basis points: 12 is 1200, 12.5 is 1250. */
export function lossBpOf(percent: number): number {
  return Math.round(percent * 100);
}

/** Basis points as the form shows them: 1200 is 12. */
export function lossPercentOf(bp: number): number {
  return bp / 100;
}

const hasTwoDecimalsAtMost = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

// ── Stock items (D12) ────────────────────────────────────────────────────

const name = z
  .string(STOCK_MESSAGES.nameMissing)
  .trim()
  .min(1, STOCK_MESSAGES.nameMissing)
  .max(MAX_STOCK_NAME, STOCK_MESSAGES.nameTooLong);
/** Blank is no category. */
const category = z
  .string()
  .trim()
  .max(MAX_STOCK_CATEGORY, STOCK_MESSAGES.categoryTooLong)
  .nullable()
  .transform((value) => (value ? value : null));
const packSize = z.number(STOCK_MESSAGES.packSize).nullable();
const packLabel = z
  .string(STOCK_MESSAGES.packTogether)
  .trim()
  .max(MAX_PACK_LABEL, STOCK_MESSAGES.packLabelTooLong)
  .nullable()
  .transform((value) => (value ? value : null));
const lowAt = z.number(STOCK_MESSAGES.lowAt);
const lossPercent = z.number(STOCK_MESSAGES.lossPercent);

interface ItemFields {
  unit?: StockUnit;
  packSize?: number | null;
  packLabel?: string | null;
  lowAt?: number;
  lossPercent?: number;
}

/** The rules across fields, with `{unit}` filled when the body has one. */
function checkItemFields(value: ItemFields, ctx: z.RefinementCtx, partial: boolean) {
  const unit = value.unit ?? "units";
  const sizeGiven = value.packSize !== undefined && value.packSize !== null;
  const labelGiven = value.packLabel !== undefined && value.packLabel !== null;
  const sizeSent = value.packSize !== undefined;
  const labelSent = value.packLabel !== undefined;
  if (sizeGiven !== labelGiven || (partial && sizeSent !== labelSent)) {
    ctx.addIssue({
      code: "custom",
      path: [sizeGiven || (partial && sizeSent) ? "packLabel" : "packSize"],
      message: STOCK_MESSAGES.packTogether,
    });
  } else if (
    sizeGiven &&
    (!Number.isInteger(value.packSize) || value.packSize! < 1 || value.packSize! > MAX_PACK_SIZE)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["packSize"],
      message: fillStockMessage("packSize", { unit }),
    });
  }
  if (
    value.lowAt !== undefined &&
    (!Number.isInteger(value.lowAt) || value.lowAt < 0 || value.lowAt > MAX_LOW_AT)
  ) {
    ctx.addIssue({ code: "custom", path: ["lowAt"], message: fillStockMessage("lowAt", { unit }) });
  }
  if (
    value.lossPercent !== undefined &&
    (value.lossPercent < 0 ||
      value.lossPercent > MAX_LOSS_PERCENT ||
      !hasTwoDecimalsAtMost(value.lossPercent))
  ) {
    ctx.addIssue({ code: "custom", path: ["lossPercent"], message: STOCK_MESSAGES.lossPercent });
  }
}

/** `lossPercent` as `lossBp`, so the use case stores what it reads. */
function withLossBp<T extends { lossPercent?: number }>({ lossPercent: percent, ...rest }: T) {
  return {
    ...rest,
    ...(percent !== undefined && { lossBp: lossBpOf(percent) }),
  } as Omit<T, "lossPercent"> & { lossBp?: number };
}

/**
 * `POST /stock/items` (D12): the item starts with nothing on hand and no
 * count. `lossPercent` is read as `lossBp` (12 → 1200). Accepts an
 * `Idempotency-Key`.
 */
export const createStockItemSchema = z
  .object({
    name,
    station: stockStation,
    category: category.optional(),
    unit: stockUnitSchema,
    packSize: packSize.optional(),
    packLabel: packLabel.optional(),
    lowAt: lowAt.default(0),
    lossPercent: lossPercent.default(0),
  })
  .superRefine((value, ctx) => checkItemFields(value, ctx, false))
  .transform((value) => {
    const { lossBp, ...rest } = withLossBp(value);
    return {
      ...rest,
      category: rest.category ?? null,
      packSize: rest.packSize ?? null,
      packLabel: rest.packLabel ?? null,
      lossBp: lossBp ?? 0,
    };
  })
  .meta({ id: "CreateStockItem" });
export type CreateStockItem = z.output<typeof createStockItemSchema>;
export type CreateStockItemInput = z.input<typeof createStockItemSchema>;

/**
 * `PATCH /stock/items/{id}` (D12): the fields sent change, with the version
 * read (DEC-0020). `packSize` and `packLabel` come together; `null` for
 * both clears the pack. `station` and `unit` cannot change once the item is
 * in use. Accepts an `Idempotency-Key`.
 */
export const updateStockItemSchema = z
  .object({
    version,
    name: name.optional(),
    station: stockStation.optional(),
    category: category.optional(),
    unit: stockUnitSchema.optional(),
    packSize: packSize.optional(),
    packLabel: packLabel.optional(),
    lowAt: lowAt.optional(),
    lossPercent: lossPercent.optional(),
  })
  .superRefine((value, ctx) => checkItemFields(value, ctx, true))
  .transform(withLossBp)
  .meta({ id: "UpdateStockItem" });
export type UpdateStockItem = z.output<typeof updateStockItemSchema>;
export type UpdateStockItemInput = z.input<typeof updateStockItemSchema>;

/** `POST /stock/items/{id}/archive` and `/restore` (D12). Accepts an `Idempotency-Key`. */
export const stockItemVersionSchema = z.object({ version }).meta({ id: "StockItemVersion" });
export type StockItemVersion = z.infer<typeof stockItemVersionSchema>;

/** `onHand` as whole packs and the rest (D6), or `null` without a pack size or below zero. */
export const stockPacksSchema = z
  .object({ whole: z.int(), rest: z.int() })
  .nullable()
  .meta({ id: "StockPacks" });
export type StockPacks = z.infer<typeof stockPacksSchema>;

/** A stock item as the stock screen shows it (D14). */
export const stockItemSchema = z
  .object({
    id,
    name: z.string(),
    station: stationSchema,
    category: z.string().nullable(),
    unit: stockUnitSchema,
    packSize: z.int().nullable(),
    packLabel: z.string().nullable(),
    /** Base units; below zero means a delivery was not entered (D7). */
    onHand: z.int(),
    packs: stockPacksSchema,
    lowAt: z.int(),
    lossPercent: z.number(),
    /** `onHand <= lowAt` (D8). */
    low: z.boolean(),
    /** `onHand < 0` (D7). */
    countNeeded: z.boolean(),
    countedAt: when.nullable(),
    /** Of the screen's day (D11), in base units. */
    usedToday: z.int(),
    wasteToday: z.int(),
    /** Live serves whose recipe uses it. */
    recipeCount: z.int(),
    archivedAt: when.nullable(),
    version: z.int(),
  })
  .meta({ id: "StockItem" });
export type StockItemView = z.infer<typeof stockItemSchema>;

/** `GET /stock/items` (D14): every station the caller may view when none is named. */
export const stockItemListQuerySchema = z.object({
  station: stockStation.optional(),
  /** `true` for the archived items instead of the live ones. */
  archived: z
    .enum(["true", "false"], STOCK_MESSAGES.archivedQuery)
    .default("false")
    .transform((value) => value === "true"),
});
export type StockItemListQuery = z.output<typeof stockItemListQuerySchema>;

/** The day the stock screen's "used today" and "waste today" are of (D11). */
export const stockDaySchema = z
  .object({ businessDate: z.iso.date(), open: z.boolean() })
  .nullable()
  .meta({ id: "StockDay" });
export type StockDay = z.infer<typeof stockDaySchema>;

export const stockItemListSchema = z
  .object({
    /** The open business day, else the last closed one, else `null` (D11). */
    day: stockDaySchema,
    /** How many listed items have no count (D22's warning). */
    neverCounted: z.int(),
    /** Low items first, then by category, then name. Not paged. */
    items: z.array(stockItemSchema),
  })
  .meta({ id: "StockItemList" });
export type StockItemList = z.infer<typeof stockItemListSchema>;

// ── Deliveries, waste and counts (D13) ───────────────────────────────────

const amountShape = {
  quantity: z.number(STOCK_MESSAGES.unitsQuantity),
  in: z.enum(["units", "packs"], STOCK_MESSAGES.amountIn),
};

function checkAmount(value: { quantity: number; in: "units" | "packs" }, ctx: z.RefinementCtx) {
  const max = value.in === "packs" ? MAX_PACKS : MAX_UNITS;
  if (!Number.isInteger(value.quantity) || value.quantity < 1 || value.quantity > max) {
    ctx.addIssue({
      code: "custom",
      path: ["quantity"],
      message: value.in === "packs" ? STOCK_MESSAGES.packsQuantity : STOCK_MESSAGES.unitsQuantity,
    });
  }
}

/** An amount in base units or in packs (D13); packs on an item with no pack size is the use case's. */
export const stockAmountSchema = z.object(amountShape).superRefine(checkAmount);
export type StockAmount = z.infer<typeof stockAmountSchema>;

const optionalReason = (tooLong: string) =>
  z
    .string()
    .trim()
    .max(MAX_STOCK_REASON, tooLong)
    .optional()
    .transform((value) => (value ? value : undefined));

/** `POST /stock/items/{id}/receipts` (D13): a `receive` row. Accepts an `Idempotency-Key`. */
export const receiveStockSchema = z
  .object({ ...amountShape, note: optionalReason(STOCK_MESSAGES.noteTooLong) })
  .superRefine(checkAmount)
  .meta({ id: "ReceiveStock" });
export type ReceiveStock = z.output<typeof receiveStockSchema>;

/** `POST /stock/items/{id}/waste` (D13): a `waste` row, with why. Accepts an `Idempotency-Key`. */
export const wasteStockSchema = z
  .object({
    ...amountShape,
    reason: z
      .string(STOCK_MESSAGES.wasteReason)
      .trim()
      .min(1, STOCK_MESSAGES.wasteReason)
      .max(MAX_STOCK_REASON, STOCK_MESSAGES.reasonTooLong),
  })
  .superRefine(checkAmount)
  .meta({ id: "WasteStock" });
export type WasteStock = z.output<typeof wasteStockSchema>;

/**
 * `POST /stock/items/{id}/counts` (D13): what was found, and the amount on
 * hand the count started from. A count that differs needs `reason` (the
 * use case's, as it knows `onHand`). Accepts an `Idempotency-Key`.
 */
export const countStockSchema = z
  .object({
    counted: z
      .int(STOCK_MESSAGES.counted)
      .min(0, STOCK_MESSAGES.counted)
      .max(MAX_UNITS, STOCK_MESSAGES.counted),
    onHandSeen: z.int(STOCK_MESSAGES.onHandSeen),
    reason: optionalReason(STOCK_MESSAGES.reasonTooLong),
  })
  .meta({ id: "CountStock" });
export type CountStock = z.output<typeof countStockSchema>;

// ── The history (D14) ────────────────────────────────────────────────────

/**
 * A comma-separated list of movement kinds (`?kinds=waste,count_adjust`),
 * read as the array; an unknown kind refuses the field. Empty is every kind.
 */
const kinds = z
  .string()
  .max(200)
  .transform((text, ctx): StockMovementKind[] => {
    const items = text
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (items.some((item) => !(STOCK_MOVEMENT_KINDS as readonly string[]).includes(item))) {
      ctx.addIssue({ code: "custom", message: STOCK_MESSAGES.kinds, input: text });
      return z.NEVER;
    }
    return [...new Set(items)] as StockMovementKind[];
  });

/** `GET /stock/items/{id}/movements` (D14). The cursor carries no filter. */
export const stockMovementQuerySchema = z.object({
  kinds: kinds.optional(),
  /** `nextCursor` of the page before; only this list's. */
  cursor: z.string().min(1, STOCK_MESSAGES.badCursor).max(200, STOCK_MESSAGES.badCursor).optional(),
});
export type StockMovementQuery = z.output<typeof stockMovementQuerySchema>;

/** One movement as the item's history shows it (D14). */
export const stockMovementSchema = z
  .object({
    /** The `BigInt` id as a string. */
    id: z.string(),
    at: when,
    kind: stockMovementKindSchema,
    /** Signed base units. */
    quantity: z.int(),
    /** `onHand` once this row and every older one had happened. */
    balanceAfter: z.int(),
    reason: z.string().nullable(),
    /** A `consume` row's ticket, labelled `B-12`. */
    ticket: z.object({ id, label: z.string() }).nullable(),
    actor: person,
    /** The business day's local date, or `null` outside a day. */
    businessDate: z.iso.date().nullable(),
  })
  .meta({ id: "StockMovement" });
export type StockMovementView = z.infer<typeof stockMovementSchema>;

export const stockMovementPageSchema = z
  .object({
    /** Newest first by `at`, then `id`; 50 a page. */
    movements: z.array(stockMovementSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "StockMovementPage" });
export type StockMovementPage = z.infer<typeof stockMovementPageSchema>;

// ── Recipes (D9) ─────────────────────────────────────────────────────────

/** `GET /stock/recipes?itemId=` (D9). */
export const recipeQuerySchema = z.object({ itemId: z.uuid("No such menu item") });
export type RecipeQuery = z.infer<typeof recipeQuerySchema>;

export const recipeComponentSchema = z
  .object({
    stockItemId: id,
    name: z.string(),
    unit: stockUnitSchema,
    archived: z.boolean(),
    /** Base units for one serve, before loss. */
    quantity: z.int(),
  })
  .meta({ id: "RecipeComponent" });
export type RecipeComponentView = z.infer<typeof recipeComponentSchema>;

/** One live serve with its recipe (D9). */
export const serveRecipeSchema = z
  .object({
    serveId: id,
    name: z.string(),
    components: z.array(recipeComponentSchema),
    /** Servings left (D4), or `null` for an untracked serve. */
    left: z.int().nullable(),
    /** The serve's version, sent back with a save (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "ServeRecipe" });
export type ServeRecipeView = z.infer<typeof serveRecipeSchema>;

export const recipeListSchema = z
  .object({
    item: z.object({ id, name: z.string(), station: stationSchema }),
    serves: z.array(serveRecipeSchema),
  })
  .meta({ id: "RecipeList" });
export type RecipeList = z.infer<typeof recipeListSchema>;

/**
 * `PUT /stock/recipes/{serveId}` (D9): the serve's whole recipe; an empty
 * list makes it untracked. The stock items' existence, state and station,
 * and a stock item twice, are the use case's. Accepts an `Idempotency-Key`.
 */
export const setRecipeSchema = z
  .object({
    version,
    components: z
      .array(
        z.object({
          stockItemId: z.uuid(STOCK_MESSAGES.componentItem),
          quantity: z
            .int(STOCK_MESSAGES.componentQuantity)
            .min(1, STOCK_MESSAGES.componentQuantity)
            .max(MAX_RECIPE_QUANTITY, STOCK_MESSAGES.componentQuantity),
        }),
      )
      .max(MAX_RECIPE_COMPONENTS, STOCK_MESSAGES.tooManyComponents),
  })
  .meta({ id: "SetRecipe" });
export type SetRecipe = z.infer<typeof setRecipeSchema>;

// ── Servings left (D4) ───────────────────────────────────────────────────

/** `GET /stock/servings-left` (D4): every tracked live serve of a shown item; none while tracking is off. */
export const servingsLeftSchema = z
  .object({
    tracking: z.boolean(),
    serves: z.array(z.object({ serveId: id, left: z.int() })),
  })
  .meta({ id: "ServingsLeft" });
export type ServingsLeft = z.infer<typeof servingsLeftSchema>;
