/**
 * What a serve uses (EPIC-09/D3), in whole base units: the recipe's amount
 * plus the item's loss, rounded up once per ticket line, so nothing is lost
 * to fractions over a shift.
 */

/** Basis points in a whole (10000 = 100%). */
const WHOLE = 10_000;

/** One component's use for a line: `ceil(quantity × lineQuantity × (1 + loss))`. */
export function amountFor(quantity: number, lineQuantity: number, lossBp: number): number {
  return Math.ceil((quantity * lineQuantity * (WHOLE + lossBp)) / WHOLE);
}

/** One serving of a component with its loss: what servings left divides by (D4). */
export function perServing(quantity: number, lossBp: number): number {
  return amountFor(quantity, 1, lossBp);
}

/** A ticket line: a serve and how many of it. */
export interface UseLine {
  serveId: string;
  quantity: number;
}

/** One recipe component of a serve, with its stock item's loss. */
export interface UseComponent {
  serveId: string;
  stockItemId: string;
  quantity: number;
  lossBp: number;
}

/**
 * The stock a ticket uses: per stock item, the sum over its lines of
 * `amountFor`, each line rounded on its own (D3), so one `consume` row per
 * stock item (`stock_movement_consume_once`). A serve with no components
 * uses nothing. In the order the items first appear.
 */
export function ticketUse(
  lines: readonly UseLine[],
  components: readonly UseComponent[],
): { stockItemId: string; amount: number }[] {
  const used = new Map<string, number>();
  for (const line of lines) {
    for (const component of components) {
      if (component.serveId !== line.serveId) continue;
      const amount = amountFor(component.quantity, line.quantity, component.lossBp);
      used.set(component.stockItemId, (used.get(component.stockItemId) ?? 0) + amount);
    }
  }
  return [...used].map(([stockItemId, amount]) => ({ stockItemId, amount }));
}
