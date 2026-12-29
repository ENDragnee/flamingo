import { createApiHandler, openApiDocument } from "@waldo/api";
import { afterAll, describe, expect, it } from "vitest";
import { platform } from "@/server/api/platform";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, ORIGIN, putFlag, signedInStaff } from "./helpers";
import { errorOf } from "./service-helpers";

/**
 * The route rule of EPIC-09/D16 (FEATURE-0901 task 1.7; stock-control spec
 * "Waiter tries the stock screen", "Bad body from someone not allowed"):
 * every stock route lists its permission in `middleware`, before
 * `idempotent` and before the query or body is read, so a caller without it
 * gets 403 whatever they sent; while `stock` is off for someone every
 * `stock.*` permission answers `module-off`; and a group the app has not
 * wired answers `unavailable`.
 *
 * The routes are read from the OpenAPI document, so a route a lane adds
 * under the `stock` tag is checked here too. The API is built with every
 * stock group left out, so this holds once the lanes have wired theirs.
 * `GET /stock/servings-left` is the menu's (`menu.item.view`, D4): waiters
 * read it, so it is checked on its own.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const api = createApiHandler({ ...platform, modules: { stock: {} } });

const admin = await signedInStaff("admin", "stock-routes-boss@example.et");
const waiter = await signedInStaff("waiter", "stock-routes-waiter@example.et");
const cashier = await signedInStaff("cashier", "stock-routes-cashier@example.et");
const bartender = await signedInStaff("bartender", "stock-routes-bar@example.et");
const kitchen = await signedInStaff("kitchen", "stock-routes-kitchen@example.et");
/** Refused while stock is off, so their denials are only those. */
const off = {
  admin: await signedInStaff("admin", "stock-routes-off-boss@example.et"),
  bartender: await signedInStaff("bartender", "stock-routes-off-bar@example.et"),
  kitchen: await signedInStaff("kitchen", "stock-routes-off-kitchen@example.et"),
};

const paths = openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {};
type Method = "get" | "post" | "put" | "patch" | "delete";
interface Operation {
  method: Method;
  path: string;
}
const SERVINGS: Operation = { method: "get", path: "/stock/servings-left" };
/** Every operation tagged `stock`, as the OpenAPI document lists them. */
const stockOperations: Operation[] = Object.entries(paths).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const)
    .filter((method) => (item?.[method]?.tags ?? []).includes("stock"))
    .map((method) => ({ method, path })),
);
/** The routes on a `stock.*` permission: all but servings left. */
const guarded = stockOperations.filter(
  (operation) => operation.method !== SERVINGS.method || operation.path !== SERVINGS.path,
);
const key = ({ method, path }: Operation) => `${method.toUpperCase()} ${path}`;

const SOME_ID = "00000000-0000-4000-8000-000000000001";
/** A body each write accepts, so the answer is the slot's. */
const VALID_BODY: Record<string, unknown> = {
  "POST /stock/items": {
    name: "Gin",
    station: "bar",
    unit: "ml",
    packSize: 750,
    packLabel: "bottle",
  },
  "PATCH /stock/items/{id}": { version: 0, lowAt: 1500 },
  "POST /stock/items/{id}/archive": { version: 0 },
  "POST /stock/items/{id}/restore": { version: 0 },
  "PUT /stock/recipes/{serveId}": {
    version: 0,
    components: [{ stockItemId: SOME_ID, quantity: 40 }],
  },
  "POST /stock/items/{id}/receipts": { quantity: 2, in: "packs" },
  "POST /stock/items/{id}/waste": { quantity: 40, in: "units", reason: "Bottle knocked over" },
  "POST /stock/items/{id}/counts": { counted: 4160, onHandSeen: 4200 },
};
/** A query each read accepts. */
const VALID_QUERY: Record<string, string> = {
  "GET /stock/items": "station=bar",
  "GET /stock/recipes": `itemId=${SOME_ID}`,
};

/** The operation with `{param}` filled, the query given and the body given (none for a read). */
const call = (
  operation: Operation,
  cookie: string,
  input: { id: string; query: string; body: unknown },
) =>
  api(
    new Request(
      `${ORIGIN}/api/v1${operation.path.replace(/\{[^}]+\}/g, input.id)}?${input.query}`,
      {
        method: operation.method.toUpperCase(),
        headers: { origin: ORIGIN, cookie, "content-type": "application/json" },
        ...(operation.method === "get" ? {} : { body: JSON.stringify(input.body) }),
      },
    ),
  );
const bad = (operation: Operation, cookie: string) =>
  call(operation, cookie, {
    id: "not-an-id",
    query: "station=cellar&archived=maybe&itemId=nope&kinds=bogus&cursor=",
    body: {},
  });
const valid = (operation: Operation, cookie: string) =>
  call(operation, cookie, {
    id: SOME_ID,
    query: VALID_QUERY[key(operation)] ?? "",
    body: VALID_BODY[key(operation)] ?? {},
  });

/** Every operation's answer to `send`, as `{ route, status, code }` for one readable diff. */
async function answers(
  operations: Operation[],
  send: (operation: Operation) => Response | Promise<Response>,
) {
  const all = [];
  for (const operation of operations) {
    const response = await send(operation);
    const error = response.status >= 400 ? await errorOf(response) : null;
    all.push({ route: key(operation), status: response.status, code: error?.code });
  }
  return all;
}
/**
 * The reasons of someone's refusals, from the audit log (a staff 403 does
 * not say why), oldest first.
 */
async function deniedReasons(actorId: string) {
  await audit.flush();
  const entries = await auditEntries("auth.denied", actorId);
  return entries.map((entry) => (entry.metadata as { reason: string }).reason);
}
const every = (operations: Operation[], answer: Record<string, unknown>) =>
  operations.map((operation) => ({ route: key(operation), ...answer }));

describe("the stock routes (D16)", () => {
  it("are the items, recipes, servings left, movements and history", () => {
    expect(stockOperations.map(key).sort()).toEqual(
      expect.arrayContaining([
        "GET /stock/items",
        "GET /stock/items/{id}",
        "POST /stock/items",
        "PATCH /stock/items/{id}",
        "POST /stock/items/{id}/archive",
        "POST /stock/items/{id}/restore",
        "GET /stock/recipes",
        "PUT /stock/recipes/{serveId}",
        "GET /stock/servings-left",
        "POST /stock/items/{id}/receipts",
        "POST /stock/items/{id}/waste",
        "POST /stock/items/{id}/counts",
        "GET /stock/items/{id}/movements",
      ]),
    );
  });

  it("answer 401 to someone signed out", async () => {
    for (const operation of stockOperations) {
      expect({ route: key(operation), status: (await bad(operation, "")).status }).toEqual({
        route: key(operation),
        status: 401,
      });
    }
  });
});

describe("while stock is off", () => {
  it("refuse every stock.* route with module-off, to admin too, whatever was sent", async () => {
    for (const person of [off.admin, off.bartender, off.kitchen]) {
      expect(await answers(guarded, (operation) => bad(operation, person.cookie))).toEqual(
        every(guarded, { status: 403, code: "forbidden" }),
      );
      expect(await deniedReasons(person.id)).toEqual(guarded.map(() => "module-off"));
    }
  });
});

describe("while stock is on", () => {
  it("turns stock on", async () => {
    expect((await putFlag("stock", { defaultValue: true }, admin.cookie)).status).toBe(200);
  });

  it("Waiter tries the stock screen, Bad body from someone not allowed: 403 on every route", async () => {
    for (const person of [waiter, cashier]) {
      expect(await answers(guarded, (operation) => bad(operation, person.cookie))).toEqual(
        every(guarded, { status: 403, code: "forbidden" }),
      );
      expect(await deniedReasons(person.id)).toEqual(guarded.map(() => "not-granted"));
    }
  });

  it("refuses the bartender receive, count, the item writes and recipes, whatever was sent", async () => {
    const theirs = new Set([
      "GET /stock/items",
      "GET /stock/items/{id}",
      "POST /stock/items/{id}/waste",
      "GET /stock/items/{id}/movements",
    ]);
    const notTheirs = guarded.filter((operation) => !theirs.has(key(operation)));
    expect(notTheirs.map(key)).toEqual(
      expect.arrayContaining([
        "POST /stock/items/{id}/receipts",
        "POST /stock/items/{id}/counts",
        "POST /stock/items",
        "PATCH /stock/items/{id}",
        "POST /stock/items/{id}/archive",
        "POST /stock/items/{id}/restore",
        "GET /stock/recipes",
        "PUT /stock/recipes/{serveId}",
      ]),
    );
    for (const person of [bartender, kitchen]) {
      expect(await answers(notTheirs, (operation) => bad(operation, person.cookie))).toEqual(
        every(notTheirs, { status: 403, code: "forbidden" }),
      );
      expect(await deniedReasons(person.id)).toEqual(notTheirs.map(() => "not-granted"));
      const own = guarded.filter((operation) => theirs.has(key(operation)));
      expect(await answers(own, (operation) => valid(operation, person.cookie))).toEqual(
        every(own, { status: 503, code: "unavailable" }),
      );
    }
  });

  it("answer unavailable while the route's slot is undefined", async () => {
    expect(await answers(stockOperations, (operation) => valid(operation, admin.cookie))).toEqual(
      every(stockOperations, { status: 503, code: "unavailable" }),
    );
  });

  it("let a waiter and the cashier read servings left, on the menu's permission", async () => {
    for (const person of [waiter, cashier]) {
      const response = await valid(SERVINGS, person.cookie);
      expect(response.status).toBe(503);
      expect((await errorOf(response)).code).toBe("unavailable");
    }
  });
});
