import { ApiError, type MenuItem, type MenuServe } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { saveServes, servesRefusalOf, type ServeApi } from "./save-serves";

const serve = (id: string, name: string, sortOrder: number, over: Partial<MenuServe> = {}) => ({
  id,
  name,
  price: 100,
  sortOrder,
  retiredAt: null,
  version: 3,
  ...over,
});
const item = (serves: MenuServe[]): MenuItem => ({
  id: "i",
  categoryId: "c",
  name: "Whisky",
  description: null,
  station: "bar",
  tags: [],
  sortOrder: 0,
  soldOutReason: null,
  hiddenAt: null,
  serves,
  version: 0,
});
const whisky = item([serve("s", "Single", 0), serve("d", "Double", 1)]);

/** Records the calls and answers the item as the server would leave it. */
function fakeApi(start: MenuItem, refuse?: (call: string) => unknown) {
  const calls: string[] = [];
  let serves = start.serves;
  const answer = async (call: string, next: () => MenuServe[]) => {
    calls.push(call);
    const error = refuse?.(call);
    if (error) throw error;
    serves = next();
    return item(serves);
  };
  const change = (id: string, over: Partial<MenuServe>) => () =>
    serves.map((other) => (other.id === id ? { ...other, ...over } : other));
  const api: ServeApi = {
    add: ({ name, price }) =>
      answer(`add ${name}`, () => [
        ...serves,
        serve(`new-${name}`, name, serves.length, { price }),
      ]),
    update: (id, { name, price, version }) =>
      answer(`update ${id} ${name} ${price} v${version}`, change(id, { name, price })),
    retire: (id) => answer(`retire ${id}`, change(id, { retiredAt: "2026-12-28T08:00:00Z" })),
    reorder: (ids) =>
      answer(`reorder ${ids.join(" ")}`, () =>
        serves.map((other) => ({ ...other, sortOrder: ids.indexOf(other.id) })),
      ),
  };
  return { api, calls };
}

const save = async (wanted: Parameters<typeof saveServes>[2], from = whisky) => {
  const { api, calls } = fakeApi(from);
  await saveServes(api, from, wanted);
  return calls;
};
const single = { id: "s", name: "Single", price: 100 };
const double = { id: "d", name: "Double", price: 100 };

describe("saveServes", () => {
  it("sends only what changed, with the version loaded", async () => {
    expect(await save([single, double])).toEqual([]);
    expect(await save([single, { ...double, price: 120 }])).toEqual(["update d Double 120 v3"]);
  });

  it("puts a new serve where it was typed", async () => {
    expect(await save([single, { name: "Shot", price: 50 }, double])).toEqual([
      "add Shot",
      "reorder s new-Shot d",
    ]);
  });

  it("removes one that was left out", async () => {
    expect(await save([double])).toEqual(["retire s"]);
  });

  it("adds before it removes when every serve is replaced", async () => {
    expect(await save([{ name: "Glass", price: 50 }])).toEqual([
      "add Glass",
      "retire s",
      "retire d",
    ]);
  });

  it("changes the serve that was removed and typed in again", async () => {
    expect(await save([{ name: "Single", price: 90 }, double])).toEqual(["update s Single 90 v3"]);
  });

  it("leaves retired serves alone", async () => {
    const from = item([
      serve("old", "Shot", 0, { retiredAt: "2026-12-01T08:00:00Z" }),
      serve("s", "Single", 1),
    ]);
    expect(await save([single], from)).toEqual([]);
  });
});

describe("servesRefusalOf", () => {
  const taken = new ApiError(409, "conflict", "This item already has a serve with this name", {
    fields: [{ field: "name", messages: ["Taken"] }],
  });
  const refusal = async (wanted: Parameters<typeof saveServes>[2], refused: string) => {
    const { api } = fakeApi(whisky, (call) => (call.startsWith(refused) ? taken : null));
    return servesRefusalOf(await saveServes(api, whisky, wanted).catch((error: unknown) => error));
  };

  it("puts the message beside the row it was saving", async () => {
    const refused = await refusal([single, double, { name: "Shot", price: 50 }], "add");
    expect(refused.fields).toEqual({ "serves.2.name": "Taken" });
  });

  it("says so when some of it was saved", async () => {
    const refused = await refusal(
      [
        { ...single, price: 90 },
        { name: "Shot", price: 50 },
      ],
      "add",
    );
    expect(refused.fields).toEqual({});
    expect(refused.message).toMatch(/changes before that were saved/);
  });
});
