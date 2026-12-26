// Flamingo's demo data for `pnpm db:seed` (FEATURE-0209): the v2 prototype's
// menu (idea-board/v2/js/app.js), its four sections and 15 tables. Screens
// follow v4 (DEC-0031), but the demo menu stays v2's (EPIC-02/D11).
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { REGULAR_SERVE } from "@waldo/core/menu";
import { withTx, type Db, type Station, type TableShape } from "@waldo/db";

/** A serve and its price in whole santim. */
type DemoServe = readonly [name: string, price: number];

/** Every item has at least one serve (EPIC-02/D2). */
type DemoItem = { name: string; description: string; tags?: string[] } & (
  | { /** The item's only serve, named "Regular". */ price: number; serves?: never }
  | { price?: never; serves: DemoServe[] }
);

interface DemoCategory {
  name: string;
  /** Where its items are made: v2 sends "Drinks" and "Alcohol drinks" to the bar. */
  station: Station;
  items?: DemoItem[];
  /** One level of nesting only (EPIC-02/D3). */
  children?: { name: string; items: DemoItem[] }[];
}

const lager = "Ethiopian lager, 330 ml bottle";

export const DEMO_MENU: DemoCategory[] = [
  {
    name: "Breakfast",
    station: "kitchen",
    items: [
      {
        name: "Chechebsa",
        price: 28000,
        description: "Torn flatbread fried in spiced butter, honey",
        tags: ["House"],
      },
      {
        name: "Firfir",
        price: 30000,
        description: "Injera tossed in berbere sauce and butter",
        tags: ["Spicy"],
      },
      {
        name: "Ful",
        price: 26000,
        description: "Mashed fava beans, egg, tomato, warm bread",
        tags: ["Vegan"],
      },
      {
        name: "Enkulal firfir",
        price: 32000,
        description: "Scrambled eggs, onion, tomato, green pepper",
      },
      { name: "Fatira", price: 35000, description: "Flaky layered pastry, egg, honey" },
    ],
  },
  {
    name: "Dinner",
    station: "kitchen",
    items: [
      {
        name: "Special tibs",
        price: 65000,
        description: "Sautéed beef, onion, rosemary, injera",
        tags: ["Spicy"],
      },
      {
        name: "Doro wat",
        price: 72000,
        description: "Slow chicken stew, egg, injera",
        tags: ["Spicy"],
      },
      { name: "Grilled tilapia", price: 60000, description: "Whole lake fish, lemon, awaze" },
      { name: "Kitfo", price: 70000, description: "Spiced minced beef, ayib, gomen, injera" },
    ],
  },
  {
    name: "Lunch",
    station: "kitchen",
    items: [
      {
        name: "Beyaynetu",
        price: 48000,
        description: "Fasting platter of seven stews on injera",
        tags: ["Vegan"],
      },
      {
        name: "Shiro",
        price: 38000,
        description: "Chickpea stew, garlic, injera",
        tags: ["Vegan"],
      },
      {
        name: "Beef sambusa, 3",
        price: 22000,
        description: "Spiced beef, crisp pastry, awaze dip",
      },
      {
        name: "Chicken wings",
        price: 48000,
        description: "Berbere glaze, cooling yogurt",
        tags: ["Spicy"],
      },
      { name: "Loaded fries", price: 26000, description: "Fries, cheese, mitmita mayo" },
      {
        name: "Kitfo sliders",
        price: 52000,
        description: "Spiced minced beef, ayib, gomen, soft buns",
      },
    ],
  },
  {
    name: "Drinks",
    station: "bar",
    children: [
      {
        name: "Soft drinks",
        items: [
          {
            name: "Ambo water",
            price: 6000,
            description: "Sparkling mineral water, 500 ml bottle",
          },
          { name: "Coca-Cola", price: 8000, description: "330 ml glass bottle" },
          { name: "Fresh mango juice", price: 15000, description: "Pressed to order" },
          {
            name: "Spris",
            price: 12000,
            description: "Layered avocado, mango and papaya juice",
          },
        ],
      },
      {
        name: "Hot drinks",
        items: [
          { name: "Macchiato", price: 7000, description: "Espresso, a little milk" },
          {
            name: "Jebena buna",
            price: 9000,
            description: "Ethiopian coffee from the clay pot, three rounds",
          },
        ],
      },
    ],
  },
  {
    name: "Alcohol drinks",
    station: "bar",
    children: [
      {
        name: "Cocktails",
        items: [
          {
            name: "Flamingo spritz",
            price: 42000,
            description: "Aperol, passion fruit, prosecco, soda",
            tags: ["House"],
          },
          { name: "Tej sour", price: 36000, description: "Honey wine, lemon, egg white, bitters" },
          { name: "Mojito", price: 38000, description: "White rum, lime, mint, soda" },
          { name: "Negroni", price: 45000, description: "Gin, Campari, sweet vermouth" },
          {
            name: "Passion martini",
            price: 48000,
            description: "Vodka, passion fruit, vanilla, prosecco side",
          },
        ],
      },
      {
        name: "Spirits",
        items: [
          {
            name: "Johnnie Walker Black",
            description: "Blended Scotch, 12 years",
            serves: [
              ["Single", 45000],
              ["Double", 85000],
              ["Bottle", 950000],
            ],
          },
          {
            name: "Johnnie Walker Red",
            description: "Blended Scotch",
            serves: [
              ["Single", 30000],
              ["Double", 56000],
              ["Bottle", 600000],
            ],
          },
          {
            name: "Hennessy VS",
            description: "Cognac",
            serves: [
              ["Single", 60000],
              ["Double", 115000],
              ["Bottle", 1200000],
            ],
          },
          {
            name: "Gordon's gin",
            description: "London dry gin, with tonic on request",
            serves: [
              ["Single", 28000],
              ["Double", 52000],
              ["Bottle", 500000],
            ],
          },
          {
            name: "Smirnoff vodka",
            description: "Triple distilled vodka",
            serves: [
              ["Single", 25000],
              ["Double", 47000],
              ["Bottle", 450000],
            ],
          },
          {
            name: "Jägermeister",
            description: "Herbal liqueur, served ice cold",
            serves: [
              ["Shot", 35000],
              ["Bottle", 550000],
            ],
          },
        ],
      },
      {
        name: "Draft",
        items: [
          {
            name: "Habesha draft",
            description: "Ethiopian lager on tap",
            serves: [
              ["Glass", 9000],
              ["Pint", 13000],
              ["Jug", 36000],
            ],
          },
          {
            name: "St. George draft",
            description: "Ethiopian lager on tap",
            serves: [
              ["Glass", 9000],
              ["Pint", 13000],
              ["Jug", 36000],
            ],
          },
        ],
      },
      {
        name: "Beer",
        items: [
          { name: "St. George", price: 12000, description: lager },
          { name: "Habesha", price: 12000, description: lager },
          { name: "Walia", price: 12000, description: lager },
          { name: "Heineken", price: 18000, description: "Imported lager, 330 ml bottle" },
        ],
      },
      {
        name: "Wine",
        items: [
          {
            name: "Rift Valley red",
            description: "Ethiopian red, Ziway",
            serves: [
              ["Glass", 30000],
              ["Bottle", 135000],
            ],
          },
          {
            name: "Gouder red",
            description: "Ethiopian red, Awash winery",
            serves: [
              ["Glass", 22000],
              ["Bottle", 95000],
            ],
          },
          {
            name: "Prosecco",
            description: "Italian sparkling, extra dry",
            serves: [
              ["Glass", 35000],
              ["Bottle", 160000],
            ],
          },
        ],
      },
      {
        name: "Tej",
        items: [
          {
            name: "Tej",
            description: "House honey wine, from the barrel",
            serves: [
              ["Berele", 18000],
              ["Bottle", 45000],
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Dessert and cakes",
    station: "kitchen",
    items: [
      { name: "Tiramisu", price: 28000, description: "Ethiopian coffee, mascarpone" },
      { name: "Chocolate cake", price: 30000, description: "Dark chocolate layers, ganache" },
      { name: "Cheesecake", price: 32000, description: "Baked, passion fruit glaze" },
      {
        name: "Fruit platter",
        price: 35000,
        description: "Mango, papaya, pineapple, banana",
        tags: ["Vegan"],
      },
    ],
  },
];

export const DEMO_SECTIONS = ["Lounge", "VIP", "Terrace", "Bar"] as const;

interface DemoTable {
  label: string;
  section: (typeof DEMO_SECTIONS)[number];
  seats: number;
  shape: TableShape;
  /** Floor-plan box, in percent of the section's area. */
  box: readonly [posX: number, posY: number, width: number, height: number];
}

export const DEMO_TABLES: DemoTable[] = [
  { label: "L1", section: "Lounge", seats: 4, shape: "round", box: [5, 10, 19, 30] },
  { label: "L2", section: "Lounge", seats: 4, shape: "round", box: [29, 10, 19, 30] },
  { label: "L3", section: "Lounge", seats: 6, shape: "round", box: [53, 10, 19, 30] },
  { label: "L4", section: "Lounge", seats: 4, shape: "round", box: [5, 58, 19, 30] },
  { label: "L5", section: "Lounge", seats: 4, shape: "round", box: [29, 58, 19, 30] },
  { label: "L6", section: "Lounge", seats: 6, shape: "round", box: [53, 58, 19, 30] },
  { label: "V1", section: "VIP", seats: 8, shape: "booth", box: [6, 14, 40, 34] },
  { label: "V2", section: "VIP", seats: 10, shape: "booth", box: [54, 14, 40, 34] },
  { label: "T1", section: "Terrace", seats: 4, shape: "square", box: [5, 26, 17, 34] },
  { label: "T2", section: "Terrace", seats: 4, shape: "square", box: [28, 26, 17, 34] },
  { label: "T3", section: "Terrace", seats: 4, shape: "square", box: [51, 26, 17, 34] },
  { label: "T4", section: "Terrace", seats: 2, shape: "square", box: [74, 26, 17, 34] },
  { label: "B1", section: "Bar", seats: 2, shape: "round", box: [10, 56, 15, 30] },
  { label: "B2", section: "Bar", seats: 2, shape: "round", box: [33, 56, 15, 30] },
  { label: "B3", section: "Bar", seats: 2, shape: "round", box: [56, 56, 15, 30] },
];

/** Rows `seedDemoData` added, by kind. All zero when the data was already there. */
export interface DemoSeedResult {
  categories: number;
  items: number;
  serves: number;
  sections: number;
  tables: number;
}

/** 16 random bytes in base64url, never derived from the label (EPIC-02/D7). */
function newQrCode(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
}

/**
 * Adds the demo menu, sections and tables that are missing, in one
 * transaction. Safe to run again: rows are matched on their natural keys
 * (category name; item name in its category; serve name on its item; live
 * section name; live table label), and a row that exists is left as it is,
 * so a second run adds nothing and never undoes an admin's edits. A lock
 * makes simultaneous runs wait for each other. Writes no audit entries.
 */
export async function seedDemoData(db: Db): Promise<DemoSeedResult> {
  const added: DemoSeedResult = { categories: 0, items: 0, serves: 0, sections: 0, tables: 0 };

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-data'))`;

      async function category(name: string, parentId: string | null, sortOrder: number) {
        const found = await tx.menuCategory.findUnique({ where: { name }, select: { id: true } });
        if (found) return found.id;
        added.categories += 1;
        return (await tx.menuCategory.create({ data: { name, parentId, sortOrder } })).id;
      }

      async function items(categoryId: string, station: Station, list: DemoItem[]) {
        for (const [sortOrder, item] of list.entries()) {
          let itemId = (
            await tx.menuItem.findUnique({
              where: { categoryId_name: { categoryId, name: item.name } },
              select: { id: true },
            })
          )?.id;
          if (!itemId) {
            added.items += 1;
            itemId = (
              await tx.menuItem.create({
                data: {
                  categoryId,
                  name: item.name,
                  description: item.description,
                  station,
                  tags: item.tags ?? [],
                  sortOrder,
                },
              })
            ).id;
          }
          const serves =
            item.price === undefined ? item.serves : [[REGULAR_SERVE, item.price] as const];
          for (const [serveOrder, [name, price]] of serves.entries()) {
            const where = { itemId_name: { itemId, name } };
            if (await tx.menuServe.findUnique({ where, select: { id: true } })) continue;
            added.serves += 1;
            await tx.menuServe.create({ data: { itemId, name, price, sortOrder: serveOrder } });
          }
        }
      }

      for (const [sortOrder, top] of DEMO_MENU.entries()) {
        const topId = await category(top.name, null, sortOrder);
        await items(topId, top.station, top.items ?? []);
        for (const [childOrder, child] of (top.children ?? []).entries()) {
          const childId = await category(child.name, topId, childOrder);
          await items(childId, top.station, child.items);
        }
      }

      const sectionIds = new Map<string, string>();
      for (const [sortOrder, name] of DEMO_SECTIONS.entries()) {
        // Names are citext and unique among live sections (EPIC-02/D8).
        const found = await tx.section.findFirst({
          where: { name, removedAt: null },
          select: { id: true },
        });
        if (found) {
          sectionIds.set(name, found.id);
          continue;
        }
        added.sections += 1;
        sectionIds.set(name, (await tx.section.create({ data: { name, sortOrder } })).id);
      }

      for (const { label, section, seats, shape, box } of DEMO_TABLES) {
        const where = { label, removedAt: null };
        if (await tx.diningTable.findFirst({ where, select: { id: true } })) continue;
        const [posX, posY, width, height] = box;
        added.tables += 1;
        await tx.diningTable.create({
          data: {
            label,
            sectionId: sectionIds.get(section)!,
            seats,
            shape,
            posX,
            posY,
            width,
            height,
            qrCode: newQrCode(),
          },
        });
      }
    },
    { timeout: 60_000 },
  );

  return added;
}
