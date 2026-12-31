import { http, HttpResponse } from "msw";
import {
  configureApiClient,
  type CreateMenuCategory,
  type CreateMenuItem,
  type MenuCategory,
  type MenuItem,
  type MenuServe,
  type MenuServeInput,
  type OrderableItem,
  type OrderableMenu,
  type RecipeComponent,
  type RecipeList,
  type SetRecipe,
  type Station,
  type StockItem,
  type StockUnit,
  type UpdateMenuCategory,
  type UpdateMenuItem,
  type UpdateMenuServe,
} from "@waldo/api-client";
import { changed, refuse, refuseFields, sameName, type Fields } from "@/shared/testing/refusals";

/** Sample categories: name, then the one it sits inside. */
const CATEGORIES: readonly (readonly [name: string, parent?: string])[] = [
  ["Breakfast"],
  ["Mains"],
  ["Snacks"],
  ["Alcohol drinks"],
  ["Cocktails", "Alcohol drinks"],
  ["Beer", "Alcohol drinks"],
  ["Spirits", "Alcohol drinks"],
  ["Wine and tej", "Alcohol drinks"],
  ["Soft drinks"],
  ["Hot drinks"],
];

interface Sample {
  name: string;
  /** Birr: one price, or a price for each serve. */
  price: number | Record<string, number>;
  description?: string;
  tags?: string[];
  soldOut?: MenuItem["soldOutReason"];
  hidden?: boolean;
}

const ITEMS: Record<string, readonly Sample[]> = {
  Breakfast: [
    { name: "Firfir", price: 220, description: "Injera tossed in berbere sauce", tags: ["Spicy"] },
    { name: "Chechebsa", price: 280, description: "Torn flatbread, spiced butter, honey" },
    { name: "Ful", price: 260, description: "Mashed fava beans, egg, tomato", hidden: true },
  ],
  Mains: [
    {
      name: "Beef tibs",
      price: 420,
      description: "Sautéed beef, onion, rosemary",
      tags: ["Spicy"],
    },
    { name: "Doro wat", price: 520, description: "Slow chicken stew, egg, injera" },
    {
      name: "Kitfo",
      price: 480,
      description: "Spiced minced beef, ayib, gomen",
      soldOut: "manual",
    },
    { name: "Shiro with injera", price: 260, tags: ["Vegan"] },
    { name: "Beyaynetu", price: 300, description: "Fasting platter on injera", tags: ["Vegan"] },
    { name: "Pasta bolognese", price: 330 },
  ],
  Snacks: [
    { name: "Club sandwich", price: 350 },
    { name: "French fries", price: 150, tags: ["Vegan"] },
  ],
  Cocktails: [
    { name: "Mojito", price: 380 },
    { name: "Gin and tonic", price: 350 },
  ],
  Beer: [
    { name: "St. George", price: 90 },
    { name: "Habesha", price: 90 },
    { name: "Draft beer", price: { "0.3 L": 75, "0.5 L": 110 } },
  ],
  Spirits: [
    { name: "Johnnie Walker Black", price: { Single: 250, Double: 480, Bottle: 5200 } },
    { name: "Areke", price: 80 },
  ],
  "Wine and tej": [
    { name: "Rift Valley red", price: { Glass: 280, Bottle: 1350 } },
    { name: "Tej", price: 150, tags: ["House"] },
  ],
  "Soft drinks": [
    { name: "Coca-Cola", price: 60 },
    { name: "Ambo water", price: 50, soldOut: "out_of_stock" },
    { name: "Spris juice", price: 120.5 },
  ],
  "Hot drinks": [
    { name: "Buna", price: 60, tags: ["House"] },
    { name: "Macchiato", price: 70 },
  ],
};

const KITCHEN = new Set(["Breakfast", "Mains", "Snacks"]);

const categoryId = (name: string) => `category-${CATEGORIES.findIndex(([n]) => n === name) + 1}`;

const sampleCategories: MenuCategory[] = CATEGORIES.map(([name, parent], index) => ({
  id: categoryId(name),
  name,
  parentId: parent === undefined ? null : categoryId(parent),
  sortOrder: index,
  version: 0,
}));

const sampleItems: MenuItem[] = Object.entries(ITEMS).flatMap(([category, samples]) => {
  const station: Station = KITCHEN.has(category) ? "kitchen" : "bar";
  return samples.map((sample, index) => {
    const id = `${categoryId(category)}-item-${index + 1}`;
    const prices = typeof sample.price === "number" ? { Regular: sample.price } : sample.price;
    return {
      id,
      categoryId: categoryId(category),
      name: sample.name,
      description: sample.description ?? null,
      station,
      tags: sample.tags ?? [],
      sortOrder: index,
      soldOutReason: sample.soldOut ?? null,
      hiddenAt: sample.hidden ? "2026-12-01T08:00:00.000Z" : null,
      serves: Object.entries(prices).map(([name, birr], order) => ({
        id: `${id}-serve-${order + 1}`,
        name,
        price: Math.round(birr * 100),
        sortOrder: order,
        retiredAt: null,
        version: 0,
      })),
      version: 0,
    };
  });
});

/** Sample stock: name, station, unit, and what is on hand. */
const STOCK: readonly (readonly [string, Station, StockUnit, number])[] = [
  ["Johnnie Walker stock", "bar", "ml", 400],
  ["Campari stock", "bar", "ml", 700],
  ["Hennessy stock", "bar", "ml", 100],
  ["Injera stock", "kitchen", "piece", 60],
];

const sampleStock: StockItem[] = STOCK.map(([name, station, unit, onHand], index) => ({
  id: `stock-${index + 1}`,
  name,
  station,
  category: null,
  unit,
  packSize: null,
  packLabel: null,
  onHand,
  packs: null,
  lowAt: 0,
  lossPercent: 0,
  low: false,
  countNeeded: false,
  countedAt: null,
  usedToday: 0,
  wasteToday: 0,
  recipeCount: 0,
  archivedAt: name === "Hennessy stock" ? "2026-12-01T08:00:00.000Z" : null,
  version: 0,
}));

/** Rift Valley red's Glass starts with an archived stock item in its recipe. */
const sampleRecipes: Record<string, SetRecipe["components"]> = {
  [`${categoryId("Wine and tej")}-item-1-serve-1`]: [{ stockItemId: "stock-3", quantity: 50 }],
};

/** Items that count as sold before, so deleting them is refused. */
const ON_A_BILL = new Set(["Beef tibs", "Doro wat", "St. George", "Mojito"]);

/**
 * The menu routes (EPIC-02) and the stock ones its recipes use (EPIC-09/D9),
 * for component tests: each call has its own copy of the samples, which
 * writes change.
 */
export function createMenuHandlers() {
  configureApiClient("http://localhost/api/v1");
  let categories = structuredClone(sampleCategories);
  let items = structuredClone(sampleItems);
  let recipes = structuredClone(sampleRecipes);
  let nextId = 1;

  const save = (item: MenuItem) => {
    const saved = { ...item, version: item.version + 1 };
    items = items.map((other) => (other.id === saved.id ? saved : other));
    return HttpResponse.json({ data: saved });
  };

  /** Runs a write on the item the path names. */
  const withItem = async (id: unknown, write: (item: MenuItem) => Response | Promise<Response>) => {
    const item = items.find((candidate) => candidate.id === id);
    return item ? write(item) : refuse(404, "not_found", "No such item");
  };

  const detailProblems = (details: Omit<UpdateMenuItem, "version">): Fields => ({
    ...(details.name.trim() ? {} : { name: "Enter a name" }),
    ...(categories.some(({ id }) => id === details.categoryId)
      ? {}
      : { categoryId: "Choose a category" }),
    ...(["bar", "kitchen"].includes(details.station) ? {} : { station: "Choose a station" }),
  });

  /** The refusal for bad fields or a name its category already has, or `null`. */
  const refusalFor = (
    details: Omit<UpdateMenuItem, "version">,
    problems: Fields,
    ownId?: string,
  ) => {
    if (Object.keys(problems).length > 0) {
      return refuseFields(422, "validation", "Some fields are not valid", problems);
    }
    const taken = items.some(
      (item) =>
        item.id !== ownId &&
        item.categoryId === details.categoryId &&
        sameName(item.name, details.name),
    );
    const message = "This category already has an item with that name";
    return taken ? refuseFields(409, "conflict", message, { name: message }) : null;
  };

  /** The refusal for a category's name or place, or `null` (EPIC-02/D3). */
  const categoryRefusal = (
    { name, parentId }: Omit<UpdateMenuCategory, "version">,
    ownId?: string,
  ) => {
    if (!name.trim()) {
      return refuseFields(422, "validation", "Some fields are not valid", { name: "Enter a name" });
    }
    if (categories.some((other) => other.id !== ownId && sameName(other.name, name))) {
      const message = "Another category has this name";
      return refuseFields(409, "conflict", message, { name: message });
    }
    if (parentId === null) return null;
    const parent = categories.find((other) => other.id === parentId);
    const hasChildren = categories.some((other) => other.parentId === ownId);
    if (!parent || parent.parentId !== null || parentId === ownId || hasChildren) {
      const message = "Categories go only one level deep";
      return refuseFields(422, "validation", message, { parentId: message });
    }
    return null;
  };

  /** The place after the last category with this parent. */
  const lastPlace = (parentId: string | null) =>
    Math.max(-1, ...categories.filter((c) => c.parentId === parentId).map((c) => c.sortOrder)) + 1;

  const newServe = ({ name, price }: MenuServeInput, sortOrder: number): MenuServe => ({
    id: `serve-new-${nextId++}`,
    name,
    price,
    sortOrder,
    retiredAt: null,
    version: 0,
  });

  /** Serve writes leave the item's version alone, as the API does. */
  const saveServes = (item: MenuItem, serves: MenuServe[]) => {
    const saved = { ...item, serves };
    items = items.map((other) => (other.id === saved.id ? saved : other));
    return HttpResponse.json({ data: saved });
  };

  /** A name stays taken when its serve is retired. */
  const serveNameTaken = (item: MenuItem, name: string, ownId?: string) => {
    const message = "This item already has a serve with this name";
    return item.serves.some((serve) => serve.id !== ownId && serve.name === name)
      ? refuseFields(409, "conflict", message, { name: message })
      : null;
  };

  const recipeList = (item: MenuItem): RecipeList => ({
    item: { id: item.id, name: item.name, station: item.station },
    serves: item.serves
      .filter(({ retiredAt }) => retiredAt === null)
      .map(({ id, name, version }) => {
        const used = (recipes[id] ?? []).map(({ stockItemId, quantity }) => {
          const stock = sampleStock.find((other) => other.id === stockItemId)!;
          return { stock, quantity };
        });
        const components = used.map(({ stock, quantity }): RecipeComponent => ({
          stockItemId: stock.id,
          name: stock.name,
          unit: stock.unit,
          archived: stock.archivedAt !== null,
          quantity,
        }));
        const left = used.map(({ stock, quantity }) => Math.floor(stock.onHand / quantity));
        return {
          serveId: id,
          name,
          components,
          left: left.length > 0 ? Math.min(...left) : null,
          version,
        };
      }),
  });

  /** The refusal for a stock item that can't be in this recipe, or `null` (EPIC-09/D9). */
  const recipeRefusal = (station: Station, { components }: SetRecipe) => {
    const problems: Fields = {};
    components.forEach(({ stockItemId }, index) => {
      const stock = sampleStock.find(({ id }) => id === stockItemId);
      const field = `components.${index}.stockItemId`;
      if (!stock) problems[field] = "Choose a stock item from the list";
      else if (components.findIndex((other) => other.stockItemId === stockItemId) < index) {
        problems[field] = `${stock.name} is already in the recipe`;
      } else if (stock.archivedAt) problems[field] = `${stock.name} is archived`;
      else if (stock.station !== station) {
        problems[field] = `${stock.name} is kitchen stock; a bar drink can only use bar stock`;
      }
    });
    const [first] = Object.values(problems);
    return first ? refuseFields(422, "validation", first, problems) : null;
  };

  /** A category's items as ordering screens get them: no hidden ones, live serves only. */
  const orderable = (inCategory: string): OrderableItem[] =>
    items
      .filter((item) => item.categoryId === inCategory && item.hiddenAt === null)
      .map(({ id, name, description, station, tags, soldOutReason, serves }) => ({
        id,
        name,
        description,
        station,
        tags,
        soldOut: soldOutReason !== null,
        serves: serves
          .filter(({ retiredAt }) => retiredAt === null)
          .map((serve) => ({ id: serve.id, name: serve.name, price: serve.price })),
      }));

  const orderableMenu = (): OrderableMenu => {
    const inside = (parentId: string | null) =>
      categories
        .filter((category) => category.parentId === parentId)
        .map(({ id, name }) => ({ id, name, items: orderable(id) }));
    return {
      categories: inside(null).map((category) => ({
        ...category,
        children: inside(category.id),
      })),
    };
  };

  return [
    http.get("*/api/v1/stock/items", ({ request }) => {
      const station = new URL(request.url).searchParams.get("station");
      const listed = sampleStock.filter(
        (stock) => stock.archivedAt === null && (!station || stock.station === station),
      );
      return HttpResponse.json({ data: { day: null, neverCounted: 0, items: listed } });
    }),

    http.get("*/api/v1/stock/recipes", ({ request }) =>
      withItem(new URL(request.url).searchParams.get("itemId"), (item) =>
        HttpResponse.json({ data: recipeList(item) }),
      ),
    ),

    http.put("*/api/v1/stock/recipes/:serveId", async ({ params, request }) => {
      const body = (await request.json()) as SetRecipe;
      const item = items.find(({ serves }) => serves.some(({ id }) => id === params["serveId"]));
      const serve = item?.serves.find(({ id }) => id === params["serveId"]);
      if (!item || !serve) return refuse(404, "not_found", "No such serve");
      if (serve.retiredAt) {
        const message = "This serve is retired, so its recipe cannot change";
        return refuse(409, "conflict", message, { reason: "serve_retired" });
      }
      if (body.version !== serve.version) return changed();
      const refused = recipeRefusal(item.station, body);
      if (refused) return refused;
      recipes = { ...recipes, [serve.id]: body.components };
      const saved = {
        ...item,
        serves: item.serves.map((other) =>
          other.id === serve.id ? { ...other, version: other.version + 1 } : other,
        ),
      };
      items = items.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: recipeList(saved) });
    }),

    http.get("*/api/v1/stock/servings-left", () => {
      const serves = items
        .filter(({ hiddenAt }) => hiddenAt === null)
        .flatMap((item) => recipeList(item).serves)
        .flatMap(({ serveId, left }) => (left === null ? [] : [{ serveId, left }]));
      return HttpResponse.json({ data: { tracking: true, serves } });
    }),

    http.get("*/api/v1/menu", () => HttpResponse.json({ data: orderableMenu() })),

    http.get("*/api/v1/menu/categories", () => HttpResponse.json({ data: categories })),

    http.post("*/api/v1/menu/categories", async ({ request }) => {
      const { name, parentId = null } = (await request.json()) as CreateMenuCategory;
      const refused = categoryRefusal({ name, parentId });
      if (refused) return refused;
      const category: MenuCategory = {
        id: `category-new-${nextId++}`,
        name: name.trim(),
        parentId,
        sortOrder: lastPlace(parentId),
        version: 0,
      };
      categories = [...categories, category];
      return HttpResponse.json({ data: category }, { status: 201 });
    }),

    http.put("*/api/v1/menu/categories/order", async ({ request }) => {
      const { ids } = (await request.json()) as { ids: string[] };
      const parentId = categories.find(({ id }) => id === ids[0])?.parentId;
      const group = categories.filter((category) => category.parentId === parentId);
      if (group.length !== ids.length || !group.every(({ id }) => ids.includes(id))) {
        return refuse(422, "validation", "Give every category of one group, each once");
      }
      categories = categories.map((category) =>
        ids.includes(category.id) ? { ...category, sortOrder: ids.indexOf(category.id) } : category,
      );
      return HttpResponse.json({ data: categories });
    }),

    http.patch("*/api/v1/menu/categories/:id", async ({ params, request }) => {
      const { name, parentId, version } = (await request.json()) as UpdateMenuCategory;
      const category = categories.find(({ id }) => id === params["id"]);
      if (!category) return refuse(404, "not_found", "No such category");
      const refused = categoryRefusal({ name, parentId }, category.id);
      if (refused) return refused;
      if (version !== category.version) return changed();
      const saved: MenuCategory = {
        ...category,
        name: name.trim(),
        parentId,
        sortOrder: parentId === category.parentId ? category.sortOrder : lastPlace(parentId),
        version: version + 1,
      };
      categories = categories.map((other) => (other.id === saved.id ? saved : other));
      return HttpResponse.json({ data: saved });
    }),

    http.get("*/api/v1/menu/items", () => HttpResponse.json({ data: items })),

    http.post("*/api/v1/menu/items", async ({ request }) => {
      const { serves = [], description, tags, ...body } = (await request.json()) as CreateMenuItem;
      const details = { ...body, description: description ?? null, tags };
      const refused = refusalFor(details, detailProblems(details));
      if (refused) return refused;
      const item: MenuItem = {
        ...details,
        tags: tags ?? [],
        id: `item-new-${nextId++}`,
        sortOrder: items.filter((other) => other.categoryId === details.categoryId).length,
        soldOutReason: null,
        hiddenAt: null,
        serves: serves.map(newServe),
        version: 0,
      };
      items = [...items, item];
      return HttpResponse.json({ data: item }, { status: 201 });
    }),

    http.patch("*/api/v1/menu/items/:id", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { version, ...details } = (await request.json()) as UpdateMenuItem;
        const refused = refusalFor(details, detailProblems(details), item.id);
        if (refused) return refused;
        return version === item.version ? save({ ...item, ...details }) : changed();
      }),
    ),

    http.post("*/api/v1/menu/items/:id/serves", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const body = (await request.json()) as MenuServeInput;
        return (
          serveNameTaken(item, body.name) ??
          saveServes(item, [...item.serves, newServe(body, item.serves.length)])
        );
      }),
    ),

    http.put("*/api/v1/menu/items/:id/serves/order", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { ids } = (await request.json()) as { ids: string[] };
        const live = item.serves.filter(({ retiredAt }) => retiredAt === null);
        if (live.length !== ids.length || !live.every(({ id }) => ids.includes(id))) {
          return refuse(422, "validation", "Give every live serve of the item, each once");
        }
        return saveServes(
          item,
          item.serves.map((serve) =>
            ids.includes(serve.id) ? { ...serve, sortOrder: ids.indexOf(serve.id) } : serve,
          ),
        );
      }),
    ),

    http.patch("*/api/v1/menu/items/:id/serves/:serveId", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { version, ...body } = (await request.json()) as UpdateMenuServe;
        const serve = item.serves.find(({ id }) => id === params["serveId"]);
        if (!serve) return refuse(404, "not_found", "No such serve");
        const refused = serveNameTaken(item, body.name, serve.id);
        if (refused) return refused;
        if (version !== serve.version) return changed();
        const saved = { ...serve, ...body, version: version + 1 };
        return saveServes(
          item,
          item.serves.map((other) => (other.id === saved.id ? saved : other)),
        );
      }),
    ),

    http.post("*/api/v1/menu/items/:id/serves/:serveId/retire", ({ params }) =>
      withItem(params["id"], (item) => {
        if (item.serves.filter(({ retiredAt }) => retiredAt === null).length === 1) {
          return refuse(409, "conflict", "An item needs at least one serve");
        }
        const retiredAt = new Date().toISOString();
        return saveServes(
          item,
          item.serves.map((serve) =>
            serve.id === params["serveId"] ? { ...serve, retiredAt } : serve,
          ),
        );
      }),
    ),

    http.put("*/api/v1/menu/items/:id/sold-out", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { soldOut } = (await request.json()) as { soldOut: boolean };
        // `out_of_stock` belongs to stock and is never changed here (EPIC-02/D4).
        if (item.soldOutReason !== (soldOut ? null : "manual")) return changed();
        return save({ ...item, soldOutReason: soldOut ? "manual" : null });
      }),
    ),

    http.put("*/api/v1/menu/items/:id/hide", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { hidden } = (await request.json()) as { hidden: boolean };
        return save({ ...item, hiddenAt: hidden ? new Date().toISOString() : null });
      }),
    ),

    http.delete("*/api/v1/menu/items/:id", ({ params }) =>
      withItem(params["id"], (item) => {
        if (ON_A_BILL.has(item.name)) {
          return refuse(
            409,
            "conflict",
            "This item is on a past bill, so it cannot be deleted. Hide it from the menu instead",
            { offer: "hide" },
          );
        }
        items = items.filter(({ id }) => id !== item.id);
        return HttpResponse.json({ data: item });
      }),
    ),
  ];
}
