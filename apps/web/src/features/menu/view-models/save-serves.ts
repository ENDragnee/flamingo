import type { MenuItem, MenuServe, MenuServeInput, UpdateMenuServe } from "@waldo/api-client";
import type { Refusal } from "@/shared/api-refusal";
import { refusalOf, type ServeInput } from "./item-form";
import { liveServes } from "./menu-admin";

/** The calls that change an item's serves; each answers the item as saved. */
export interface ServeApi {
  add: (body: MenuServeInput) => Promise<MenuItem>;
  update: (serveId: string, body: UpdateMenuServe) => Promise<MenuItem>;
  retire: (serveId: string) => Promise<MenuItem>;
  reorder: (ids: string[]) => Promise<MenuItem>;
}

/** A save that stopped at one call. The ones before it are saved. */
export class ServesNotSaved extends Error {
  constructor(
    override readonly cause: unknown,
    /** Whether anything was saved before it stopped. */
    readonly partly: boolean,
    /** The row of the form it was saving, if it was one. */
    readonly row?: number,
  ) {
    super("The serves were not all saved", { cause });
  }
}

/**
 * Makes an item's serves the ones in `wanted`, in that order. The API saves
 * one serve per call (EPIC-02/D2), so this sends only what differs from
 * `item`, the item as the form loaded it, whose versions go with the edits
 * (DEC-0020).
 */
export async function saveServes(
  api: ServeApi,
  item: MenuItem,
  wanted: readonly ServeInput[],
): Promise<void> {
  const before = liveServes(item);
  const byId = new Map(before.map((serve) => [serve.id, serve]));
  const kept = new Set(wanted.flatMap(({ id }) => (id && byId.has(id) ? [id] : [])));
  // A serve removed and typed in again is the same one: its name stays taken.
  const rows = wanted.map((serve): { serve: ServeInput; old: MenuServe | undefined } => {
    const old = serve.id
      ? byId.get(serve.id)
      : before.find(({ id, name }) => name === serve.name && !kept.has(id));
    if (old) kept.add(old.id);
    return { serve, old };
  });

  let latest = item;
  let partly = false;
  const send = async (call: Promise<MenuItem>, row?: number) => {
    try {
      latest = await call;
      partly = true;
    } catch (error) {
      throw new ServesNotSaved(error, partly, row);
    }
  };
  const retireOthers = async () => {
    for (const { id } of before) if (!kept.has(id)) await send(api.retire(id));
  };

  // Removing first frees nothing up, but an item must never be without a serve.
  const keepsOne = kept.size > 0;
  if (keepsOne) await retireOthers();
  const ids: string[] = [];
  for (const [index, { serve, old }] of rows.entries()) {
    const { name, price } = serve;
    if (old) {
      ids.push(old.id);
      if (old.name !== name || old.price !== price) {
        await send(api.update(old.id, { name, price, version: old.version }), index);
      }
    } else {
      const known = new Set(latest.serves.map(({ id }) => id));
      await send(api.add({ name, price }), index);
      const added = latest.serves.find((other) => !known.has(other.id) && other.name === name);
      if (added) ids.push(added.id);
    }
  }
  if (!keepsOne) await retireOthers();

  const live = liveServes(latest).map(({ id }) => id);
  // One that someone else added meanwhile goes last.
  const order = [...ids, ...live.filter((id) => !ids.includes(id))];
  if (order.join() !== live.join()) await send(api.reorder(order));
}

/** The refusal for a save that stopped, with its messages beside the row it was saving. */
export function servesRefusalOf(error: unknown): Refusal {
  if (!(error instanceof ServesNotSaved)) return refusalOf(error);
  const { message, fields } = refusalOf(error.cause);
  if (error.partly) {
    return {
      message: `${message.replace(/\.$/, "")}. The changes before that were saved, and the form now shows them.`,
      fields: {},
    };
  }
  return {
    message,
    fields: Object.fromEntries(
      Object.entries(fields).map(([field, text]) => [`serves.${error.row ?? 0}.${field}`, text]),
    ),
  };
}
