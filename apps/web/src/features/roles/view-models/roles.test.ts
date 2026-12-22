import type { Role } from "@waldo/api-client";
import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  CHANGED_ELSEWHERE,
  EMPTY_ROLE_FORM,
  formFromRole,
  grantsFromForm,
  moduleGroups,
  NAME_MISSING,
  permissionSummary,
  pickScope,
  refusalOf,
  roleFormProblem,
  staleGrants,
  togglePermission,
} from "./roles";

const role = (overrides: Partial<Role> = {}): Role => ({
  key: "bar_lead",
  name: "Bar lead",
  system: false,
  grantsAll: false,
  staffCount: 0,
  permissions: [],
  version: 3,
  ...overrides,
});

describe("moduleGroups", () => {
  it("groups permissions by module, with switchable modules marked by their flag", () => {
    const groups = moduleGroups();
    const service = groups.find((group) => group.module === "service");
    expect(service).toMatchObject({ name: "Service", flag: undefined });
    expect(service?.permissions.find((p) => p.key === "service.ticket.advance")?.scopes).toEqual([
      "bar",
      "kitchen",
    ]);
    expect(groups.find((group) => group.module === "inn")?.flag).toBe("inn");
    // Everyone may change their own password; no role grants it.
    expect(groups.flatMap((g) => g.permissions).map((p) => p.key)).not.toContain(
      "staff.own-password.change",
    );
  });
});

describe("the role form", () => {
  it("reads a role's grants, keeping scopes and leaving stale ones out", () => {
    const form = formFromRole(
      role({
        permissions: [
          { permission: "service.bill.open", scope: null, stale: false },
          { permission: "service.ticket.advance", scope: "bar", stale: false },
          { permission: "gone.thing.do", scope: null, stale: true },
        ],
      }),
    );
    expect(form).toEqual({
      name: "Bar lead",
      version: 3,
      grants: {
        "service.bill.open": { all: true, scopes: [] },
        "service.ticket.advance": { all: false, scopes: ["bar"] },
      },
    });
    expect(
      staleGrants(
        role({ permissions: [{ permission: "gone.thing.do", scope: null, stale: true }] }),
      ),
    ).toEqual([{ permission: "gone.thing.do", scope: null }]);
  });

  it("sends grants in catalog order, one per scope picked", () => {
    let form = togglePermission(EMPTY_ROLE_FORM, "service.ticket.advance", true);
    form = togglePermission(form, "service.bill.open", true);
    expect(grantsFromForm(form)).toEqual([
      { permission: "service.bill.open" },
      { permission: "service.ticket.advance" },
    ]);
    form = pickScope(form, "service.ticket.advance", { scope: "kitchen", held: true });
    form = pickScope(form, "service.ticket.advance", { scope: "bar", held: true });
    expect(grantsFromForm(form)).toEqual([
      { permission: "service.bill.open" },
      { permission: "service.ticket.advance", scope: "bar" },
      { permission: "service.ticket.advance", scope: "kitchen" },
    ]);
    // Switching off the last scope leaves every scope, never none.
    form = pickScope(form, "service.ticket.advance", { scope: "bar", held: false });
    form = pickScope(form, "service.ticket.advance", { scope: "kitchen", held: false });
    expect(form.grants["service.ticket.advance"]).toEqual({ all: true, scopes: [] });
    expect(grantsFromForm(togglePermission(form, "service.bill.open", false))).toEqual([
      { permission: "service.ticket.advance" },
    ]);
  });

  it("needs a name", () => {
    expect(roleFormProblem(EMPTY_ROLE_FORM)).toBe(NAME_MISSING);
    expect(roleFormProblem({ ...EMPTY_ROLE_FORM, name: "Runner" })).toBeNull();
  });
});

describe("permissionSummary and refusals", () => {
  it("counts permissions, and says admin holds every one", () => {
    expect(permissionSummary(role({ grantsAll: true }))).toBe("Every permission");
    expect(
      permissionSummary(
        role({
          permissions: [
            { permission: "service.ticket.advance", scope: "bar", stale: false },
            { permission: "service.ticket.advance", scope: "kitchen", stale: false },
          ],
        }),
      ),
    ).toBe("1 permission");
  });

  it("shows a rule's words, and a lost race in the role's words", () => {
    expect(
      refusalOf(
        new ApiError(403, "forbidden", "This role is held by 2 staff", { rule: "role-in-use" }),
      ).message,
    ).toBe("This role is held by 2 staff");
    expect(refusalOf(new ApiError(409, "record_changed", "x")).message).toBe(CHANGED_ELSEWHERE);
  });
});
