import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  AuthorizationError,
  createAccess,
  createGuard,
  type CreateAccessOptions,
  type Grant,
  type Principal,
} from "./index";

interface Staff extends Principal {
  flags?: string[];
}

const PERMISSIONS = [
  { key: "service.bill.view", name: "View bills" },
  { key: "service.bill.void", name: "Void a bill" },
  { key: "service.bill.discount", name: "Discount a bill" },
  { key: "service.round.send", name: "Send a round" },
  { key: "service.ticket.advance", name: "Move tickets", scopes: ["bar", "kitchen"] },
  { key: "stock.item.receive", name: "Receive stock" },
] as const;
type Key = (typeof PERMISSIONS)[number]["key"];

const options: CreateAccessOptions<Staff, Key> = {
  modules: { service: { name: "Service" }, stock: { name: "Stock", flag: "stock" } },
  permissions: PERMISSIONS,
  flagsOf: (principal) => new Set(principal.flags),
  rules: [
    {
      name: "owner-sends",
      effect: "allow",
      permissions: ["service.round.send"],
      when: ({ principal, resource }) => resource!.attributes!.ownerId === principal.id,
    },
    {
      name: "bill-closed",
      effect: "deny",
      permissions: ["service.round.send", "service.bill.discount"],
      when: ({ resource }) => resource?.attributes?.status === "closed",
    },
    {
      name: "over-limit",
      effect: "deny",
      permissions: ["service.bill.discount"],
      when: ({ context }) => Number(context?.amount ?? 0) > 200,
      refusal: { message: "Ask an admin to approve this", details: { limit: 200 } },
    },
  ],
};
const access = createAccess(options);

const staff = (id: string, role: string, grants: readonly Grant[] | "*", flags?: string[]) =>
  ({ id, role, grants, ...(flags && { flags }) }) satisfies Staff;
const holds = (...keys: Key[]): Grant[] => keys.map((permission) => ({ permission }));

const admin = staff("a1", "admin", "*");
const waiter = staff("w1", "waiter", holds("service.bill.view"));
const otherWaiter = staff("w2", "waiter", holds("service.bill.view"));
const cashier = staff("c1", "cashier", holds("service.bill.view", "service.bill.discount"));
const bartender = staff("b1", "bartender", [
  { permission: "service.ticket.advance", scope: "bar" },
]);

const bill = (status: string) => ({
  resource: { kind: "bill", id: "b1", attributes: { ownerId: "w1", status } },
});

describe("createAccess", () => {
  it("allows what the role holds and refuses the rest", () => {
    expect(access.check(cashier, "service.bill.discount")).toEqual({
      allowed: true,
      reason: "allowed",
      permission: "service.bill.discount",
      module: "service",
    });
    expect(access.check(waiter, "service.bill.void")).toEqual({
      allowed: false,
      reason: "not-granted",
      permission: "service.bill.void",
      module: "service",
    });
  });

  it("refuses a permission the code does not declare, admin included", () => {
    const stale = staff("s1", "old", [{ permission: "service.bill.shred" }]);
    for (const principal of [stale, admin]) {
      expect(access.check(principal, "service.bill.shred" as Key)).toMatchObject({
        allowed: false,
        reason: "unknown-permission",
      });
    }
  });

  it("refuses everyone while the module is off, and only then", () => {
    expect(access.check(admin, "stock.item.receive")).toMatchObject({
      allowed: false,
      reason: "module-off",
      module: "stock",
    });
    const withStock = (grants: readonly Grant[] | "*") => staff("x", "x", grants, ["stock"]);
    expect(access.can(withStock("*"), "stock.item.receive")).toBe(true);
    expect(access.can(withStock([]), "stock.item.receive")).toBe(false);
  });

  it("limits a scoped grant to its scope, and a grant without one covers all", () => {
    expect(access.can(bartender, "service.ticket.advance", { scope: "bar" })).toBe(true);
    expect(access.check(bartender, "service.ticket.advance", { scope: "kitchen" })).toMatchObject({
      allowed: false,
      reason: "out-of-scope",
      scope: "kitchen",
    });
    const both = staff("m1", "manager", holds("service.ticket.advance"));
    expect(access.can(both, "service.ticket.advance", { scope: "kitchen" })).toBe(true);
  });

  it("refuses a check that forgets the scope, or names one that does not exist", () => {
    for (const principal of [bartender, admin]) {
      expect(access.check(principal, "service.ticket.advance").reason).toBe("invalid-scope");
      expect(access.check(principal, "service.ticket.advance", { scope: "patio" }).reason).toBe(
        "invalid-scope",
      );
    }
    expect(access.check(cashier, "service.bill.view", { scope: "bar" }).reason).toBe(
      "invalid-scope",
    );
  });

  it("lets an allow rule grant by attribute, naming the rule", () => {
    expect(access.check(waiter, "service.round.send", bill("open"))).toMatchObject({
      allowed: true,
      rule: "owner-sends",
    });
    expect(access.can(otherWaiter, "service.round.send", bill("open"))).toBe(false);
  });

  it("lets a deny rule win over an allow rule, a grant and admin", () => {
    expect(access.check(admin, "service.bill.discount", bill("closed"))).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
      rule: "bill-closed",
    });
    expect(access.can(waiter, "service.round.send", bill("closed"))).toBe(false);
    expect(access.can(admin, "service.bill.void", bill("closed"))).toBe(true);
  });

  it("gives rules the request's own facts", () => {
    expect(access.can(cashier, "service.bill.discount", { context: { amount: 200 } })).toBe(true);
    expect(access.can(cashier, "service.bill.discount", { context: { amount: 201 } })).toBe(false);
  });

  it("fails closed when a rule throws", () => {
    const boom = () => {
      throw new Error("boom");
    };
    const throwing = createAccess<Staff, Key>({
      ...options,
      rules: [
        { name: "a", effect: "allow", permissions: ["service.bill.void"], when: boom },
        { name: "d", effect: "deny", permissions: ["service.bill.view"], when: boom },
      ],
    });
    expect(throwing.check(waiter, "service.bill.void").reason).toBe("not-granted");
    expect(throwing.check(admin, "service.bill.view")).toMatchObject({
      reason: "denied-by-rule",
      rule: "d",
    });
  });

  it("applies a rule on every permission except those it leaves out", () => {
    const held = createAccess<Staff, Key>({
      ...options,
      rules: [{ name: "hold", effect: "deny", permissions: "*", except: ["service.bill.view"] }],
    });
    expect(held.can(admin, "service.bill.void")).toBe(false);
    expect(held.can(admin, "service.bill.view")).toBe(true);
  });

  it("throws an AuthorizationError that keeps the policy private unless a rule says otherwise", () => {
    const refused = (principal: Staff, key: Key, context = {}) => {
      try {
        access.assert(principal, key, { context });
      } catch (error) {
        return error as AuthorizationError;
      }
      throw new Error("was allowed");
    };
    const generic = refused(waiter, "service.bill.void");
    expect(generic).toBeInstanceOf(AuthorizationError);
    expect(generic).toMatchObject({
      status: 403,
      message: "You do not have permission to do this",
      decision: { reason: "not-granted" },
    });
    expect(refused(cashier, "service.bill.discount", { amount: 500 }).message).toBe(
      "Ask an admin to approve this",
    );
  });

  it("rejects definitions that are mistakes", () => {
    const build = (change: object) => () =>
      createAccess({ ...options, ...change } as CreateAccessOptions<Staff, Key>);
    const permission = (key: string, extra = {}) => ({
      rules: [],
      permissions: [{ key, name: "x", ...extra }],
    });
    expect(build(permission("round.send"))).toThrow(/not module\.resource\.action/);
    expect(build(permission("inn.room.view"))).toThrow(/unknown module/);
    expect(build(permission("service.a.b", { scopes: [] }))).toThrow(/empty list of scopes/);
    expect(build({ permissions: [...PERMISSIONS, PERMISSIONS[0]] })).toThrow(/declared twice/);
    expect(build({ flagsOf: undefined })).toThrow(/flagsOf is required/);
    expect(build({ rules: [options.rules![0], options.rules![0]] })).toThrow(/Two rules/);
    expect(build({ rules: [{ name: "r", effect: "deny", permissions: [] }] })).toThrow(
      /lists no permissions/,
    );
    expect(
      build({ rules: [{ name: "r", effect: "deny", permissions: ["service.bill.veiw"] }] }),
    ).toThrow(/unknown permissions: service\.bill\.veiw/);
  });
});

describe("createGuard", () => {
  const guard = createGuard<Staff, Key>({
    access,
    authenticate: async (headers) => (headers.get("authorization") === "token-w1" ? waiter : null),
  });
  const signedIn = new Headers({ authorization: "token-w1" });

  it("identifies the principal or returns null", async () => {
    expect(await guard.identify(signedIn)).toBe(waiter);
    expect(await guard.identify(new Headers())).toBeNull();
  });

  it("throws AuthenticationError when signed out", async () => {
    await expect(guard.requirePrincipal(new Headers())).rejects.toBeInstanceOf(AuthenticationError);
    await expect(guard.authorize(new Headers(), "service.bill.view")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("authenticates, then authorizes", async () => {
    expect(await guard.authorize(signedIn, "service.round.send", bill("open"))).toBe(waiter);
    await expect(guard.authorize(signedIn, "service.bill.void")).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
  });

  it("reports each refusal to onDenied, and still refuses when onDenied fails", async () => {
    const denied: unknown[] = [];
    const reporting = createGuard<Staff, Key>({
      access,
      authenticate: async () => waiter,
      onDenied: ({ principal, decision, resource }) => {
        denied.push([principal.id, decision.permission, decision.reason, resource?.id]);
        throw new Error("audit down");
      },
    });
    await expect(
      reporting.authorize(new Headers(), "service.bill.void", bill("open")),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await reporting.authorize(new Headers(), "service.bill.view");
    expect(denied).toEqual([["w1", "service.bill.void", "not-granted", "b1"]]);
  });
});
