import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  AuthorizationError,
  createAuthorizer,
  createGuard,
  definePolicy,
  type Principal,
} from "./index";

type Role = "admin" | "waiter" | "cashier";

const waiter: Principal<Role> = { id: "w1", roles: ["waiter"] };
const otherWaiter: Principal<Role> = { id: "w2", roles: ["waiter"] };
const cashier: Principal<Role> = { id: "c1", roles: ["cashier"] };
const admin: Principal<Role> = { id: "a1", roles: ["admin"] };

const bill = definePolicy<Role>({
  kind: "bill",
  actions: ["view", "send-round", "void", "discount"],
  rules: [
    { name: "admin-all", roles: ["admin"], actions: "*" },
    { name: "staff-view", roles: "*", actions: ["view"] },
    { name: "owner-sends", roles: ["owner"], actions: ["send-round"] },
    { name: "cashier-discount", roles: ["cashier"], actions: ["discount"] },
    {
      name: "no-changes-when-closed",
      effect: "deny",
      roles: "*",
      actions: ["send-round", "discount"],
      when: ({ resource }) => resource.attributes?.status === "closed",
    },
  ],
});

const authorizer = createAuthorizer<Role>({
  policies: [bill],
  derivedRoles: {
    owner: ({ principal, resource }) => resource.attributes?.ownerId === principal.id,
  },
});

const openBill = { kind: "bill", id: "b1", attributes: { ownerId: "w1", status: "open" } };
const closedBill = { kind: "bill", id: "b1", attributes: { ownerId: "w1", status: "closed" } };

describe("createAuthorizer", () => {
  it("allows what a role is granted and names the rule", () => {
    expect(authorizer.check(cashier, openBill, "discount")).toEqual({
      allowed: true,
      reason: "allowed",
      kind: "bill",
      action: "discount",
      rule: "cashier-discount",
    });
    expect(authorizer.can(admin, openBill, "void")).toBe(true);
  });

  it("refuses by default", () => {
    expect(authorizer.check(waiter, openBill, "void")).toMatchObject({
      allowed: false,
      reason: "no-matching-rule",
    });
    expect(authorizer.check(waiter, { kind: "room" }, "view")).toMatchObject({
      allowed: false,
      reason: "no-policy",
    });
  });

  it("grants derived roles only for the matching record", () => {
    expect(authorizer.can(waiter, openBill, "send-round")).toBe(true);
    expect(authorizer.can(otherWaiter, openBill, "send-round")).toBe(false);
  });

  it("lets a deny rule win over every allow, including admin's wildcard", () => {
    expect(authorizer.check(admin, closedBill, "discount")).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
      rule: "no-changes-when-closed",
    });
    expect(authorizer.can(waiter, closedBill, "send-round")).toBe(false);
    expect(authorizer.can(admin, closedBill, "void")).toBe(true);
  });

  it("fails closed when a condition throws", () => {
    const throwing = createAuthorizer<Role>({
      policies: [
        {
          kind: "doc",
          rules: [
            {
              roles: "*",
              actions: ["read"],
              when: () => {
                throw new Error("boom");
              },
            },
            {
              effect: "deny",
              roles: ["admin"],
              actions: ["write"],
              when: () => {
                throw new Error("boom");
              },
            },
            { roles: ["admin"], actions: ["write"] },
          ],
        },
      ],
    });
    expect(throwing.can(waiter, { kind: "doc" }, "read")).toBe(false);
    expect(throwing.check(admin, { kind: "doc" }, "write").reason).toBe("denied-by-rule");
  });

  it("lists allowed actions from the policy's vocabulary", () => {
    expect(authorizer.allowedActions(waiter, openBill)).toEqual(["view", "send-round"]);
    expect(authorizer.allowedActions(cashier, closedBill)).toEqual(["view"]);
    expect(authorizer.allowedActions(cashier, openBill, ["void", "discount"])).toEqual([
      "discount",
    ]);
  });

  it("throws an AuthorizationError carrying the decision", () => {
    expect(() => authorizer.assert(waiter, openBill, "void")).toThrow(AuthorizationError);
    expect(() => authorizer.assert(waiter, openBill, "void")).toThrow(
      expect.objectContaining({
        status: 403,
        decision: expect.objectContaining({ reason: "no-matching-rule" }),
      }),
    );
    expect(() => authorizer.assert(cashier, openBill, "discount")).not.toThrow();
  });

  it("rejects policies that are mistakes", () => {
    expect(() => createAuthorizer({ policies: [bill, bill] })).toThrow(/Two policies/);
    expect(() =>
      createAuthorizer({
        policies: [{ kind: "x", actions: ["read"], rules: [{ roles: "*", actions: ["raed"] }] }],
      }),
    ).toThrow(/unknown actions: raed/);
    expect(() =>
      createAuthorizer({ policies: [{ kind: "x", rules: [{ roles: [], actions: ["read"] }] }] }),
    ).toThrow(/no roles/);
  });
});

describe("createGuard", () => {
  const sessions = new Map<string, Principal<Role>>([["token-w1", waiter]]);
  const guard = createGuard<Principal<Role>>({
    authorizer,
    authenticate: async (headers) => sessions.get(headers.get("authorization") ?? "") ?? null,
  });

  it("identifies the principal or returns null", async () => {
    expect(await guard.identify(new Headers({ authorization: "token-w1" }))).toBe(waiter);
    expect(await guard.identify(new Headers())).toBeNull();
  });

  it("throws AuthenticationError when signed out", async () => {
    await expect(guard.requirePrincipal(new Headers())).rejects.toBeInstanceOf(AuthenticationError);
    await expect(guard.authorize(new Headers(), openBill, "view")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("authenticates, then authorizes", async () => {
    const headers = new Headers({ authorization: "token-w1" });
    expect(await guard.authorize(headers, openBill, "send-round")).toBe(waiter);
    await expect(guard.authorize(headers, openBill, "void")).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
  });

  it("reports each refusal to onDenied, and still refuses when onDenied fails", async () => {
    const denied: string[] = [];
    const reporting = createGuard<Principal<Role>>({
      authorizer,
      authenticate: async () => waiter,
      onDenied: ({ principal, decision }) => {
        denied.push(`${principal.id}:${decision.kind}.${decision.action}:${decision.reason}`);
        throw new Error("audit down");
      },
    });
    await expect(reporting.authorize(new Headers(), openBill, "void")).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    await reporting.authorize(new Headers(), openBill, "send-round");
    expect(denied).toEqual([`${waiter.id}:bill.void:no-matching-rule`]);
  });
});
