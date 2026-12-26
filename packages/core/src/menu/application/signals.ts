import type { RealtimeArea } from "@waldo/contracts";
import { currentTx } from "@waldo/db";
import type { Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

/**
 * The areas whose screens show the menu (EPIC-02/D5): the floor and the
 * cashier order from it, the stations mark items sold out. Admin listens to
 * every area.
 */
export const MENU_TOPICS = ["floor", "cashier", "bar", "kitchen"] as const satisfies RealtimeArea[];

/**
 * Tells open menus that the category or item `id` changed, and clears the
 * cached orderable menu. Called inside the write's transaction, as its last
 * step: the signal is sent once it commits, and the cache is cleared after
 * the commit and before the response, so no screen refetches a change that
 * then rolled back, and the writer's own refetch reads the change. A refusal
 * changed nothing, so it sends and clears nothing.
 */
export function signalled<T>(
  ctx: Ctx,
  result: Result<T, DomainError>,
  id: (value: T) => string,
): Result<T, DomainError> {
  if (!result.ok) return result;
  const clear = () => ctx.cache.invalidate({ kind: "menu" });
  const scope = currentTx();
  if (scope) scope.afterCommit(clear);
  else void clear();
  const event = { type: "menu.changed", id: id(result.value) } as const;
  for (const topic of MENU_TOPICS) ctx.events.add(topic, event);
  return result;
}
