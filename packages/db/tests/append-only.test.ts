import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, withTx, type Tx } from "../src";

// Connects as the owner of the tables, who also runs the migrations.
const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

const entityId = newId();
const entry = { action: "staff.updated", entityType: "staff", entityId };
beforeAll(async () => {
  await db.auditEntry.create({ data: entry });
});

/** Runs `fn` with the running app's privileges. */
const asApp = <T>(fn: (tx: Tx) => Promise<T>) =>
  withTx(db, async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE flamingo_app`;
    return fn(tx);
  });

describe("AuditEntry", () => {
  it("refuses the table owner's update, delete and truncate", async () => {
    await expect(
      db.auditEntry.updateMany({ where: { entityId }, data: { reason: "edited" } }),
    ).rejects.toThrow("AuditEntry is append-only");
    await expect(db.auditEntry.deleteMany({ where: { entityId } })).rejects.toThrow(
      "AuditEntry is append-only",
    );
    await expect(db.$executeRaw`TRUNCATE "AuditEntry"`).rejects.toThrow(
      "AuditEntry is append-only",
    );
    expect(await db.auditEntry.findMany({ where: { entityId } })).toMatchObject([{ reason: null }]);
  });

  it("lets the app's role insert and read entries, not change them", async () => {
    const id = newId();
    await asApp((tx) => tx.auditEntry.create({ data: { ...entry, entityId: id } }));
    expect(await asApp((tx) => tx.auditEntry.count({ where: { entityId: id } }))).toBe(1);

    await expect(
      asApp((tx) => tx.auditEntry.updateMany({ where: { entityId: id }, data: { reason: "x" } })),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      asApp((tx) => tx.auditEntry.deleteMany({ where: { entityId: id } })),
    ).rejects.toThrow(/permission denied/i);
  });
});

describe("flamingo_app", () => {
  it("may not change any append-only table, and may change the others", async () => {
    const rows = await db.$queryRaw<{ table: string; writable: boolean }[]>`
      SELECT relname AS "table",
             has_table_privilege('flamingo_app', oid, 'UPDATE')
               OR has_table_privilege('flamingo_app', oid, 'DELETE')
               OR has_table_privilege('flamingo_app', oid, 'TRUNCATE') AS writable
      FROM pg_class
      WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
        AND relname <> '_prisma_migrations'`;
    const readOnly = rows.filter((row) => !row.writable).map((row) => row.table);
    expect(readOnly.toSorted()).toEqual([
      "AuditEntry",
      "FolioLine",
      "RoomStatusLog",
      "StockMovement",
    ]);
  });
});
