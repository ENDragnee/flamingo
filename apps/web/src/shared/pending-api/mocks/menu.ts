import { http, HttpResponse } from "msw";
import type {
  CreateMenuCategory,
  CreateMenuItem,
  MenuCategory,
  MenuItem,
  MenuItemDetails,
  MenuServeInput,
  ReorderMenuCategories,
  ReplaceMenuServes,
  Station,
  UpdateMenuCategory,
  UpdateMenuItem,
} from "../menu";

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
        version: 0,
      })),
      version: 0,
    };
  });
});

/** Sample items that count as sold before, so deleting them is refused. */
const ON_A_BILL = new Set(["Beef tibs", "Doro wat", "St. George", "Mojito"]);

type Fields = Record<string, string>;

const refuse = (status: number, code: string, message: string, details?: object) =>
  HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });

const refuseFields = (status: number, code: string, message: string, fields: Fields) =>
  refuse(status, code, message, {
    fields: Object.entries(fields).map(([field, text]) => ({ field, messages: [text] })),
  });

function serveProblems(serves: readonly MenuServeInput[]): Fields {
  const problems: Fields = {};
  if (serves.length === 0) problems["serves"] = "Keep at least one serve";
  serves.forEach(({ name, price }, index) => {
    if (!name.trim()) problems[`serves.${index}.name`] = "Enter a name";
    if (serves.findIndex((other) => sameName(other.name, name)) < index) {
      problems[`serves.${index}.name`] = "Another serve has this name";
    }
    if (!Number.isSafeInteger(price) || price <= 0) {
      problems[`serves.${index}.price`] = "Enter a price above zero";
    }
  });
  return problems;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The menu routes over their own copy of the samples, which writes change until the page reloads. */
export function createMenuHandlers() {
  let categories = structuredClone(sampleCategories);
  let items = structuredClone(sampleItems);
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

  const detailProblems = (details: MenuItemDetails): Fields => ({
    ...(details.name.trim() ? {} : { name: "Enter a name" }),
    ...(categories.some(({ id }) => id === details.categoryId)
      ? {}
      : { categoryId: "Choose a category" }),
    ...(["bar", "kitchen"].includes(details.station) ? {} : { station: "Choose a station" }),
  });

  /** The refusal for bad fields or a name its category already has, or `null`. */
  const refusalFor = (details: MenuItemDetails, problems: Fields, ownId?: string) => {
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

  const changed = () => refuse(409, "record_changed", "This record was already handled");

  /** The refusal for a category's name or place, or `null` (EPIC-02/D3). */
  const categoryRefusal = ({ name, parentId }: CreateMenuCategory, ownId?: string) => {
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

  const toServes = (serves: readonly MenuServeInput[], before: MenuItem["serves"]) =>
    serves.map(({ id, name, price }, sortOrder) => {
      const old = before.find((serve) => serve.id === id);
      const same = old?.name === name && old.price === price && old.sortOrder === sortOrder;
      return {
        id: old?.id ?? `serve-new-${nextId++}`,
        name,
        price,
        sortOrder,
        version: old ? old.version + (same ? 0 : 1) : 0,
      };
    });

  return [
    http.get("*/api/v1/menu/categories", () => HttpResponse.json({ data: categories })),

    http.post("*/api/v1/menu/categories", async ({ request }) => {
      const { name, parentId } = (await request.json()) as CreateMenuCategory;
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
      const { parentId, ids } = (await request.json()) as ReorderMenuCategories;
      const group = categories.filter((category) => category.parentId === parentId);
      if (group.length !== ids.length || !group.every(({ id }) => ids.includes(id))) {
        return changed();
      }
      categories = categories.map((category) =>
        category.parentId === parentId
          ? { ...category, sortOrder: ids.indexOf(category.id) }
          : category,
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
      const { serves, ...details } = (await request.json()) as CreateMenuItem;
      const refused = refusalFor(details, { ...detailProblems(details), ...serveProblems(serves) });
      if (refused) return refused;
      const item: MenuItem = {
        ...details,
        id: `item-new-${nextId++}`,
        sortOrder: items.filter((other) => other.categoryId === details.categoryId).length,
        soldOutReason: null,
        hiddenAt: null,
        serves: toServes(serves, []),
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

    http.put("*/api/v1/menu/items/:id/serves", ({ params, request }) =>
      withItem(params["id"], async (item) => {
        const { version, serves } = (await request.json()) as ReplaceMenuServes;
        const problems = serveProblems(serves);
        if (Object.keys(problems).length > 0) {
          return refuseFields(422, "validation", "Some fields are not valid", problems);
        }
        return version === item.version
          ? save({ ...item, serves: toServes(serves, item.serves) })
          : changed();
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
          return refuse(409, "conflict", "This item has been on a bill, so it can't be deleted", {
            rule: "item-on-bill",
          });
        }
        items = items.filter(({ id }) => id !== item.id);
        return HttpResponse.json({ data: { id: item.id } });
      }),
    ),
  ];
}
