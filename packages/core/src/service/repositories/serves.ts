import type { Tx } from "@waldo/db";

/** A menu serve with its item, as adding it to a draft needs it (the menu's tables). */
export async function findServe(tx: Tx, id: string) {
  return tx.menuServe.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      price: true,
      retiredAt: true,
      item: {
        select: { id: true, name: true, station: true, soldOutReason: true, hiddenAt: true },
      },
    },
  });
}
