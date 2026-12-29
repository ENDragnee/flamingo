// Flamingo's demo stock for `pnpm db:seed` (FEATURE-0911, task 11.1,
// EPIC-09/D23): the v2 prototype's bar stock (`S.stock`, 22 items) and
// kitchen stock (24 items) in idea-board/v2/js/app.js, each with one opening
// count, and the recipes of the demo menu's serves: v2's `KRX` for the
// kitchen dishes, the cocktails' `rx`, the spirits', wines', tej's and
// drafts' serves (`sv`), and one piece per bottled beer and soft drink. It
// needs the demo menu and staff, so it runs after every other step.
//
// The rows are written as the stock use cases leave them (D12, D13, D21): an
// opening count is a `count_adjust` of the whole amount on hand with the
// reason "Opening count" and no business day, so `onHand` equals the sum of
// the item's movements and `countedAt` is set. It writes no `consume` row,
// notification, audit entry or `soldOutReason`, and touches no menu item,
// serve, ticket, bill or other seed's row: the `stock-sync` job works out
// the sold out once tracking is switched on (D5, D19).
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { withTx, type Db, type Station, type StockUnit, type Tx } from "@waldo/db";

/** The demo staff `demo-service.ts` adds, who count a station when there is no admin. */
const STATION_STAFF: Record<Station, string> = {
  bar: "liya@demo.flamingo.test",
  kitchen: "meron@demo.flamingo.test",
};

/** The reason on every opening count (D23). */
export const OPENING_COUNT = "Opening count";

/** 12% foam and line loss on draft beer, in basis points. */
const DRAFT_LOSS_BP = 1200;

/**
 * One v2 stock row: its key in v2, name, category (v2's `kind`), v2's `unit`
 * and its `size` in base units, the open pack's amount, the sealed packs
 * (`full`), the packs to keep (`par`), and the case when v2 counts the item
 * one by one.
 */
type V2Stock = readonly [
  key: string,
  name: string,
  category: string,
  unit: string,
  size: number,
  open: number,
  full: number,
  par: number,
  pieceCase?: readonly [label: string, size: number],
];

/** v2's bar stock, in ml. */
const BAR: readonly V2Stock[] = [
  ["jwb", "Johnnie Walker Black", "Spirits", "bottle", 750, 410, 5, 3],
  ["jwr", "Johnnie Walker Red", "Spirits", "bottle", 750, 620, 8, 4],
  ["hen", "Hennessy VS", "Spirits", "bottle", 700, 180, 2, 2],
  ["gin", "Gordon's gin", "Spirits", "bottle", 750, 300, 4, 3],
  ["vod", "Smirnoff vodka", "Spirits", "bottle", 750, 520, 6, 3],
  ["rum", "Bacardi white rum", "Spirits", "bottle", 750, 240, 3, 2],
  ["jag", "Jägermeister", "Spirits", "bottle", 700, 350, 2, 2],
  ["aperol", "Aperol", "Spirits", "bottle", 700, 90, 1, 2],
  ["campari", "Campari", "Spirits", "bottle", 750, 120, 0, 1],
  ["verm", "Martini Rosso vermouth", "Spirits", "bottle", 1000, 600, 1, 1],
  ["pros", "Prosecco", "Wine", "bottle", 750, 375, 9, 6],
  ["rvr", "Rift Valley red", "Wine", "bottle", 750, 450, 11, 6],
  ["gou", "Gouder red", "Wine", "bottle", 750, 0, 14, 6],
  ["tej", "House tej", "Tej", "jerrycan", 20000, 7300, 1, 1],
  ["hdr", "Habesha draft", "Draft", "keg", 50000, 9200, 2, 1],
  ["sdr", "St. George draft", "Draft", "keg", 30000, 21400, 1, 1],
  ["stg", "St. George", "Beer", "bottle", 330, 0, 86, 48, ["case", 24]],
  ["hab", "Habesha", "Beer", "bottle", 330, 0, 52, 48, ["case", 24]],
  ["wal", "Walia", "Beer", "bottle", 330, 0, 31, 48, ["case", 24]],
  ["hei", "Heineken", "Beer", "bottle", 330, 0, 40, 24, ["case", 24]],
  ["coke", "Coca-Cola", "Soft", "bottle", 330, 0, 60, 24, ["case", 24]],
  ["ambo", "Ambo water", "Soft", "bottle", 500, 0, 70, 24, ["case", 24]],
];

/** v2's kitchen stock, in g, or pieces for the keys in `KITCHEN_PIECES`. */
const KITCHEN: readonly V2Stock[] = [
  ["beef", "Beef, lean", "Meat", "kg pack", 1000, 650, 9, 5],
  ["chicken", "Chicken, cut in 12", "Meat", "bird", 12, 7, 4, 3],
  ["wings", "Chicken wings", "Meat", "2 kg bag", 2000, 1200, 3, 2],
  ["tilapia", "Tilapia, whole", "Fish", "fish", 1, 0, 14, 10, ["delivery", 10]],
  ["onion", "Red onion", "Produce", "10 kg sack", 10000, 4200, 1, 1],
  ["tomato", "Tomatoes", "Produce", "5 kg crate", 5000, 1800, 1, 1],
  ["potato", "Potatoes", "Produce", "25 kg sack", 25000, 6000, 1, 1],
  ["fruit", "Mixed fruit", "Produce", "5 kg crate", 5000, 2500, 1, 1],
  ["eggs", "Eggs", "Dairy and eggs", "egg", 1, 0, 84, 60, ["tray", 30]],
  ["niter", "Niter kibbeh", "Dairy and eggs", "2 kg tub", 2000, 800, 2, 2],
  ["ayib", "Ayib", "Dairy and eggs", "1 kg tub", 1000, 300, 1, 2],
  ["cheese", "Cheese", "Dairy and eggs", "1 kg block", 1000, 500, 1, 1],
  ["injera", "Injera", "Injera and bread", "injera", 1, 0, 140, 80, ["batch", 50]],
  ["buns", "Slider buns", "Injera and bread", "bun", 1, 0, 36, 24, ["bag", 24]],
  ["flour", "Wheat flour", "Dry goods", "25 kg sack", 25000, 9000, 1, 1],
  ["fava", "Fava beans", "Dry goods", "5 kg bag", 5000, 2100, 2, 1],
  ["lentil", "Red lentils", "Dry goods", "5 kg bag", 5000, 3300, 1, 1],
  ["peas", "Split peas", "Dry goods", "5 kg bag", 5000, 2900, 1, 1],
  ["shiro", "Shiro powder", "Spices", "1 kg pack", 1000, 400, 3, 3],
  ["berbere", "Berbere", "Spices", "1 kg pack", 1000, 350, 2, 2],
  ["mitmita", "Mitmita", "Spices", "500 g pack", 500, 120, 1, 1],
  ["tira", "Tiramisu", "Desserts", "tray of 12", 12, 5, 1, 1],
  ["choc", "Chocolate cake", "Desserts", "cake of 12", 12, 8, 1, 1],
  ["chees", "Cheesecake", "Desserts", "cake of 12", 12, 2, 0, 1],
];

/** The kitchen items v2 counts in pieces (its `bu` "pc"); the others are in g. */
const KITCHEN_PIECES = new Set([
  "chicken",
  "tilapia",
  "eggs",
  "injera",
  "buns",
  "tira",
  "choc",
  "chees",
]);

/** The draft beers, which lose 12% on every pour (D23). */
const DRAFTS = new Set(["hdr", "sdr"]);

/** A demo stock item as the seed writes it. */
export interface DemoStockItem {
  key: string;
  name: string;
  station: Station;
  unit: StockUnit;
  category: string;
  packLabel: string;
  packSize: number;
  onHand: number;
  lowAt: number;
  lossBp: number;
}

/**
 * D23's rule: an item v2 counts one by one (it has a case) is counted in
 * pieces, packed in its case, with `onHand` = `full` and `lowAt` = `par`;
 * any other is counted in v2's base unit, packed in v2's `unit` of `size`,
 * with `onHand` = `full × size + open` and `lowAt` = `par × size`.
 */
function demoItem(station: Station, row: V2Stock): DemoStockItem {
  const [key, name, category, unit, size, open, full, par, pieceCase] = row;
  const lossBp = DRAFTS.has(key) ? DRAFT_LOSS_BP : 0;
  if (pieceCase) {
    const [packLabel, packSize] = pieceCase;
    return {
      key,
      name,
      station,
      unit: "piece",
      category,
      packLabel,
      packSize,
      onHand: full,
      lowAt: par,
      lossBp,
    };
  }
  const base: StockUnit = station === "bar" ? "ml" : KITCHEN_PIECES.has(key) ? "piece" : "g";
  return {
    key,
    name,
    station,
    unit: base,
    category,
    packLabel: unit,
    packSize: size,
    onHand: full * size + open,
    lowAt: par * size,
    lossBp,
  };
}

/** The 46 demo stock items, bar first, in v2's order. */
export const DEMO_STOCK_ITEMS: readonly DemoStockItem[] = [
  ...BAR.map((row) => demoItem("bar", row)),
  ...KITCHEN.map((row) => demoItem("kitchen", row)),
];

/** A recipe: the demo menu item and serve, and what one serving takes, by stock key. */
export interface DemoRecipe {
  item: string;
  serve: string;
  components: readonly (readonly [key: string, quantity: number])[];
}

/** `REGULAR_SERVE`, the one serve of a simple item (EPIC-02/D2). */
const REGULAR = "Regular";

/** A simple item's recipe, on its "Regular" serve. */
const regular = (item: string, ...components: [string, number][]): DemoRecipe => ({
  item,
  serve: REGULAR,
  components,
});

/** One recipe per serve of an item sold by the measure (v2's `sv`), all from one stock item. */
const measures = (item: string, key: string, serves: [string, number][]): DemoRecipe[] =>
  serves.map(([serve, quantity]) => ({ item, serve, components: [[key, quantity]] }));

const SPIRIT: [string, number][] = [
  ["Single", 40],
  ["Double", 80],
  ["Bottle", 750],
];
const DRAFT: [string, number][] = [
  ["Glass", 330],
  ["Pint", 500],
  ["Jug", 1500],
];

/** The demo menu's recipes: v2's cocktails' `rx`, its serves' `sv`, the bottles, and `KRX`. */
export const DEMO_RECIPES: readonly DemoRecipe[] = [
  // The cocktails' `rx`.
  regular("Flamingo spritz", ["aperol", 60], ["pros", 90]),
  regular("Tej sour", ["tej", 90]),
  regular("Mojito", ["rum", 50]),
  regular("Negroni", ["gin", 30], ["campari", 30], ["verm", 30]),
  regular("Passion martini", ["vod", 45], ["pros", 60]),
  // The serves' `sv`.
  ...measures("Johnnie Walker Black", "jwb", SPIRIT),
  ...measures("Johnnie Walker Red", "jwr", SPIRIT),
  ...measures("Hennessy VS", "hen", [
    ["Single", 40],
    ["Double", 80],
    ["Bottle", 700],
  ]),
  ...measures("Gordon's gin", "gin", SPIRIT),
  ...measures("Smirnoff vodka", "vod", SPIRIT),
  ...measures("Jägermeister", "jag", [
    ["Shot", 40],
    ["Bottle", 700],
  ]),
  ...measures("Habesha draft", "hdr", DRAFT),
  ...measures("St. George draft", "sdr", DRAFT),
  ...measures("Rift Valley red", "rvr", [
    ["Glass", 150],
    ["Bottle", 750],
  ]),
  ...measures("Gouder red", "gou", [
    ["Glass", 150],
    ["Bottle", 750],
  ]),
  ...measures("Prosecco", "pros", [
    ["Glass", 125],
    ["Bottle", 750],
  ]),
  ...measures("Tej", "tej", [
    ["Berele", 330],
    ["Bottle", 750],
  ]),
  // One piece per bottled beer and soft drink.
  regular("St. George", ["stg", 1]),
  regular("Habesha", ["hab", 1]),
  regular("Walia", ["wal", 1]),
  regular("Heineken", ["hei", 1]),
  regular("Coca-Cola", ["coke", 1]),
  regular("Ambo water", ["ambo", 1]),
  // The kitchen's `KRX`.
  regular("Chechebsa", ["flour", 150], ["niter", 30]),
  regular("Firfir", ["injera", 2], ["berbere", 10], ["niter", 20]),
  regular("Ful", ["fava", 200], ["eggs", 1], ["tomato", 50]),
  regular("Enkulal firfir", ["eggs", 3], ["onion", 80], ["tomato", 100]),
  regular("Fatira", ["flour", 150], ["eggs", 2]),
  regular("Special tibs", ["beef", 250], ["onion", 100], ["injera", 2]),
  regular(
    "Doro wat",
    ["chicken", 2],
    ["eggs", 1],
    ["onion", 300],
    ["berbere", 30],
    ["niter", 40],
    ["injera", 2],
  ),
  regular("Grilled tilapia", ["tilapia", 1]),
  regular("Kitfo", ["beef", 250], ["niter", 40], ["mitmita", 5], ["ayib", 80], ["injera", 1]),
  regular("Beyaynetu", ["lentil", 100], ["peas", 100], ["injera", 3]),
  regular("Shiro", ["shiro", 80], ["injera", 2]),
  regular("Beef sambusa, 3", ["beef", 120], ["flour", 90]),
  regular("Chicken wings", ["wings", 400]),
  regular("Loaded fries", ["potato", 300], ["cheese", 60]),
  regular("Kitfo sliders", ["beef", 180], ["buns", 3], ["ayib", 60]),
  regular("Tiramisu", ["tira", 1]),
  regular("Chocolate cake", ["choc", 1]),
  regular("Cheesecake", ["chees", 1]),
  regular("Fruit platter", ["fruit", 500]),
];

/** Rows `seedDemoStock` added, by kind. All zero when the stock was already there. */
export interface DemoStockResult {
  stockItems: number;
  openingCounts: number;
  /** Serves given a recipe. */
  recipes: number;
}

export interface SeedDemoStockOptions {
  /** When the opening counts are taken. */
  now?: Date;
}

/**
 * Adds the demo stock items, their opening counts and the demo menu's
 * recipes that are missing, in one transaction (D23). Items are matched by
 * name; an item that exists is left as it is, and one whose station or unit
 * an admin changed is left out of the counts and recipes. An opening count
 * is written only for an item with no movement, and a recipe only for a
 * live serve of a shown item that has none and whose every component is
 * there in its own station, so a second run changes nothing and an admin's
 * recipe is never overwritten. Refuses to run when NODE_ENV is production,
 * as `seed-demo.mjs` does.
 */
export async function seedDemoStock(
  db: Db,
  { now = new Date() }: SeedDemoStockOptions = {},
): Promise<DemoStockResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo stock is demo data; it is not seeded in production.");
  }
  const added: DemoStockResult = { stockItems: 0, openingCounts: 0, recipes: 0 };

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-stock'))`;

      const counters = await countersOf(tx);
      /** The seed's items by v2 key, only those still in their demo station and unit. */
      const items = new Map<string, { id: string; station: Station }>();

      for (const demo of DEMO_STOCK_ITEMS) {
        let item = await tx.stockItem.findUnique({
          where: { name: demo.name },
          select: { id: true, station: true, unit: true, onHand: true },
        });
        if (!item) {
          added.stockItems += 1;
          item = await tx.stockItem.create({
            data: {
              name: demo.name,
              station: demo.station,
              unit: demo.unit,
              category: demo.category,
              packLabel: demo.packLabel,
              packSize: demo.packSize,
              lowAt: demo.lowAt,
              lossBp: demo.lossBp,
            },
            select: { id: true, station: true, unit: true, onHand: true },
          });
        }
        if (item.station !== demo.station || item.unit !== demo.unit) continue;
        items.set(demo.key, { id: item.id, station: item.station });

        const moved = await tx.stockMovement.findFirst({
          where: { stockItemId: item.id },
          select: { id: true },
        });
        const quantity = demo.onHand - item.onHand;
        if (moved || quantity === 0) continue;
        added.openingCounts += 1;
        await tx.stockMovement.create({
          data: {
            stockItemId: item.id,
            kind: "count_adjust",
            quantity,
            reason: OPENING_COUNT,
            actorId: counters[demo.station],
            businessDayId: null,
            at: now,
          },
        });
        await tx.stockItem.update({
          where: { id: item.id },
          data: { onHand: demo.onHand, countedAt: now },
        });
      }

      for (const recipe of DEMO_RECIPES) {
        const serve = await liveServe(tx, recipe);
        if (!serve) continue;
        const components = recipe.components.map(([key, quantity]) => ({
          item: items.get(key),
          quantity,
        }));
        if (components.some(({ item }) => item?.station !== serve.station)) continue;
        if (
          await tx.serveComponent.findFirst({
            where: { serveId: serve.id },
            select: { serveId: true },
          })
        ) {
          continue;
        }
        added.recipes += 1;
        await tx.serveComponent.createMany({
          data: components.map(({ item, quantity }) => ({
            serveId: serve.id,
            stockItemId: item!.id,
            quantity,
          })),
        });
      }
    },
    { timeout: 60_000 },
  );

  return added;
}

/**
 * Who takes each station's opening count: the oldest active admin, else the
 * station's demo staff (D23).
 */
async function countersOf(tx: Tx): Promise<Record<Station, string>> {
  const admin = await tx.user.findFirst({
    where: { role: "admin", banned: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  const counter = async (station: Station) => {
    if (admin) return admin.id;
    const email = STATION_STAFF[station];
    const staff = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (!staff) throw new Error(`Demo account ${email} is missing: run seedDemoService first`);
    return staff.id;
  };
  return { bar: await counter("bar"), kitchen: await counter("kitchen") };
}

/**
 * The live serve a recipe names, on the one shown menu item of that name,
 * with the item's station; `null` when there is none, or more than one item
 * of that name.
 */
async function liveServe(
  tx: Tx,
  recipe: DemoRecipe,
): Promise<{ id: string; station: Station } | null> {
  const found = await tx.menuItem.findMany({
    where: { name: recipe.item, hiddenAt: null },
    select: {
      station: true,
      serves: { where: { name: recipe.serve, retiredAt: null }, select: { id: true } },
    },
    take: 2,
  });
  const [item] = found;
  const serve = found.length === 1 ? item!.serves[0] : undefined;
  return serve ? { id: serve.id, station: item!.station } : null;
}
