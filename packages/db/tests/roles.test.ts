import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, createRoleStore } from "../src";

const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

describe("roles", () => {
  it("reads a role with its grants, and null for a missing one", async () => {
    const store = createRoleStore(db);
    const bartender = await store.find("bartender");
    expect(bartender).toMatchObject({ key: "bartender", name: "Bartender" });
    expect(bartender?.grants).toHaveLength(11);
    expect(bartender?.grants).toEqual(
      expect.arrayContaining([
        { permission: "service.ticket.advance", scope: "bar" },
        { permission: "service.bill.open-tab", scope: null },
        { permission: "service.round.send", scope: null },
        { permission: "service.ticket.serve", scope: null },
        { permission: "billing.payment.take", scope: null },
        { permission: "billing.adjustment.apply", scope: null },
        { permission: "menu.item.view", scope: null },
        { permission: "menu.item.mark-sold-out", scope: "bar" },
        { permission: "inn.folio.charge", scope: null },
        { permission: "stock.item.view", scope: "bar" },
        { permission: "stock.waste.record", scope: "bar" },
      ]),
    );
    expect(await store.find("astronaut")).toBeNull();
  });

  it("refuses the same grant twice, with or without a scope", async () => {
    for (const [roleKey, permission, scope] of [
      ["waiter", "service.bill.open", null],
      ["kitchen", "service.ticket.advance", "kitchen"],
    ] as const) {
      await expect(
        db.rolePermission.create({ data: { roleKey, permission, scope } }),
      ).rejects.toMatchObject({ code: "P2002" });
    }
  });

  it("refuses an account with an unknown role, and deleting a role an account holds", async () => {
    const account = (role: string) => ({ id: newId(), name: "X", email: `${newId()}@x.et`, role });
    await expect(db.user.create({ data: account("astronaut") })).rejects.toMatchObject({
      code: "P2003",
    });

    await db.role.create({ data: { key: "host", name: "Host" } });
    await db.user.create({ data: account("host") });
    await expect(db.role.delete({ where: { key: "host" } })).rejects.toThrow();
    expect(await db.role.count({ where: { key: "host" } })).toBe(1);
  });
});
