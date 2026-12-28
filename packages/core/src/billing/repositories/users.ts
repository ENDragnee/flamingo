import type { Tx } from "@waldo/db";

/**
 * The active accounts whose role holds `permission`: admin holds every one
 * (`"*"`, no rows stored), other roles through their grants. For the
 * notifications that go to whoever may act (EPIC-04/D5, D9).
 */
export async function holdersOf(tx: Tx, permission: string): Promise<{ id: string }[]> {
  return tx.user.findMany({
    where: {
      banned: false,
      OR: [{ role: "admin" }, { roleRecord: { permissions: { some: { permission } } } }],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}
