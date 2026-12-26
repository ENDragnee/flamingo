import type { RealtimeArea } from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

/**
 * The areas whose screens show the menu (EPIC-02/D5): the floor and the
 * cashier order from it, the stations mark items sold out. Admin listens to
 * every area.
 */
export const MENU_TOPICS = ["floor", "cashier", "bar", "kitchen"] as const satisfies RealtimeArea[];

/**
 * Clears the cached orderable menu and tells open menus that the category
 * or item `id` changed, once the write's transaction has committed
 * (`withTx` has returned), so no screen refetches a change that then rolled
 * back, and the refetch reads the change. A refusal changed nothing and
 * sends nothing.
 */
export async function signalled<T>(
  ctx: Ctx,
  result: Result<T, DomainError>,
  id: (value: T) => string,
): Promise<Result<T, DomainError>> {
  if (!result.ok) return result;
  await ctx.cache.invalidate({ kind: "menu" });
  const event = { type: "menu.changed", id: id(result.value) } as const;
  for (const topic of MENU_TOPICS) ctx.events.add(topic, event);
  return result;
}
