import { ApiError, type Role, type StaffMember } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  ACTION_FAILED,
  CHANGED_ELSEWHERE,
  initials,
  PASSWORD_TOO_SHORT,
  refusalOf,
  roleOptions,
  SERVER_UNREACHABLE,
  sortStaff,
  suggestPassword,
  temporaryPasswordProblem,
} from "./staff-admin";

const member = (overrides: Partial<StaffMember>): StaffMember => ({
  id: "u1",
  name: "Hana Tesfaye",
  email: "hana@example.test",
  role: { key: "waiter", name: "Waiter" },
  status: "active",
  mustChangePassword: false,
  version: 0,
  ...overrides,
});

describe("refusalOf", () => {
  it("shows a rule's words as the server sent them", () => {
    const error = new ApiError(403, "forbidden", "You cannot do this to your own account", {
      rule: "own-account",
    });
    expect(refusalOf(error)).toEqual({
      message: "You cannot do this to your own account",
      fields: {},
    });
  });

  it("puts a field error beside its field", () => {
    const error = new ApiError(409, "conflict", "This email is already taken", {
      fields: [{ field: "email", messages: ["This email is already taken", "second"] }],
    });
    expect(refusalOf(error).fields).toEqual({ email: "This email is already taken" });
  });

  it("names a lost race, a lost connection and an unknown failure", () => {
    expect(refusalOf(new ApiError(409, "record_changed", "x")).message).toBe(CHANGED_ELSEWHERE);
    expect(refusalOf(new ApiError(0, "network", "x")).message).toBe(SERVER_UNREACHABLE);
    expect(refusalOf(new Error("boom")).message).toBe(ACTION_FAILED);
  });
});

describe("roleOptions", () => {
  it("offers every role the roles route lists", () => {
    const roles = [{ key: "night-manager", name: "Night manager" }] as Role[];
    expect(roleOptions(roles, [])).toEqual([{ key: "night-manager", name: "Night manager" }]);
  });

  it("falls back to the system roles and the roles accounts hold", () => {
    const options = roleOptions(undefined, [
      member({ role: { key: "night-manager", name: "Night manager" } }),
    ]);
    expect(options).toContainEqual({ key: "admin", name: "Admin" });
    expect(options).toContainEqual({ key: "night-manager", name: "Night manager" });
  });
});

describe("initials", () => {
  it("takes the first and last word", () => {
    expect(initials("Hana Mekdes Tesfaye")).toBe("HT");
    expect(initials("  abel ")).toBe("A");
    expect(initials("Abel Waiter (desktop)")).toBe("AW");
    expect(initials("")).toBe("");
  });
});

describe("temporary passwords", () => {
  it("refuses one shorter than the minimum", () => {
    expect(temporaryPasswordProblem("short")).toBe(PASSWORD_TOO_SHORT);
    expect(temporaryPasswordProblem("long enough")).toBeNull();
  });

  it("suggests three groups of four readable characters", () => {
    const password = suggestPassword((size) => new Uint8Array(size).map((_, i) => i));
    expect(password).toBe("abcd-efgh-jkmn");
    expect(suggestPassword()).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(temporaryPasswordProblem(suggestPassword())).toBeNull();
  });
});

describe("sortStaff", () => {
  it("lists active accounts first, each group by name", () => {
    const sorted = sortStaff([
      member({ id: "1", name: "Zed", status: "active" }),
      member({ id: "2", name: "Abel", status: "deactivated" }),
      member({ id: "3", name: "Bina", status: "active" }),
    ]);
    expect(sorted.map((m) => m.id)).toEqual(["3", "1", "2"]);
  });
});
