import type { StaffRole } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import type { CapabilityDefinition } from "./capability-catalog";
import {
  capabilityPolicies,
  createCapabilityAuthorizer,
  splitCapability,
  type CapabilitySource,
} from "./policies";

const none = {
  admin: [],
  waiter: [],
  cashier: [],
  kitchen: [],
  bartender: [],
  front_desk: [],
  housekeeping: [],
};

const catalog: CapabilityDefinition[] = [
  { key: "round.send", module: "service", name: "Send a round" },
  { key: "round.approve", module: "service", name: "Approve rounds", screen: "/cashier" },
  { key: "ticket.advance", module: "service", name: "Move tickets", screen: "/station" },
  { key: "stock.receive", module: "stock", name: "Receive stock", flag: "stock" },
];

const source: CapabilitySource = {
  catalog,
  grants: {
    ...none,
    admin: ["*"],
    waiter: ["round.send"],
    cashier: ["round.approve"],
    bartender: ["ticket.advance:bar"],
  },
};

const as = (role: StaffRole, id = "u1") => ({ id, roles: [role] });

describe("splitCapability", () => {
  it("splits on the first dot", () => {
    expect(splitCapability("menu.mark-sold-out")).toEqual({
      kind: "menu",
      action: "mark-sold-out",
    });
    expect(() => splitCapability("nodot")).toThrow(/not <kind>.<action>/);
  });
});

describe("capabilityPolicies", () => {
  it("makes one policy per kind with the catalog's actions", () => {
    const policies = capabilityPolicies({}, source);
    expect(policies.map((policy) => [policy.kind, policy.actions])).toEqual([
      ["round", ["send", "approve"]],
      ["ticket", ["advance"]],
      ["stock", ["receive"]],
    ]);
  });
});

describe("createCapabilityAuthorizer", () => {
  const authorizer = createCapabilityAuthorizer({}, source);

  it("allows granted actions and refuses the rest", () => {
    expect(authorizer.can(as("waiter"), { kind: "round" }, "send")).toBe(true);
    expect(authorizer.can(as("waiter"), { kind: "round" }, "approve")).toBe(false);
    expect(authorizer.allowedActions(as("cashier"), { kind: "round" })).toEqual(["approve"]);
  });

  it("limits a scoped grant to its scope", () => {
    expect(
      authorizer.can(as("bartender"), { kind: "ticket", attributes: { scope: "bar" } }, "advance"),
    ).toBe(true);
    expect(
      authorizer.can(
        as("bartender"),
        { kind: "ticket", attributes: { scope: "kitchen" } },
        "advance",
      ),
    ).toBe(false);
    expect(authorizer.can(as("bartender"), { kind: "ticket" }, "advance")).toBe(true);
  });

  it("denies a flagged capability to everyone, admin included, until its flag is on", () => {
    expect(authorizer.check(as("admin"), { kind: "stock" }, "receive")).toMatchObject({
      allowed: false,
      rule: "flag-off:stock",
    });
    const withStock = createCapabilityAuthorizer({ flags: new Set(["stock"]) }, source);
    expect(withStock.can(as("admin"), { kind: "stock" }, "receive")).toBe(true);
  });

  it("reads per-principal flags when flagsOf is given", () => {
    const perUser = createCapabilityAuthorizer(
      {
        flagsOf: (principal) =>
          new Set((principal.attributes?.flags as string[] | undefined) ?? []),
      },
      source,
    );
    const admin = (flags: string[]) => ({
      id: "a1",
      roles: ["admin" as const],
      attributes: { flags },
    });
    expect(perUser.can(admin(["stock"]), { kind: "stock" }, "receive")).toBe(true);
    expect(perUser.check(admin([]), { kind: "stock" }, "receive")).toMatchObject({
      allowed: false,
      rule: "flag-off:stock",
    });
  });

  it("takes record rules from the owning module", () => {
    const owned = createCapabilityAuthorizer(
      {
        extraRules: {
          round: [
            {
              name: "only-the-bill-owner-sends",
              effect: "deny",
              roles: ["waiter"],
              actions: ["send"],
              when: ({ principal, resource }) => resource.attributes?.ownerId !== principal.id,
            },
          ],
        },
      },
      source,
    );
    expect(
      owned.can(as("waiter", "w1"), { kind: "round", attributes: { ownerId: "w1" } }, "send"),
    ).toBe(true);
    expect(
      owned.can(as("waiter", "w2"), { kind: "round", attributes: { ownerId: "w1" } }, "send"),
    ).toBe(false);
  });
});
