import { STAFF_ROLES } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { CAPABILITY_CATALOG, CAPABILITY_MODULES } from "./capability-catalog";
import { can, screensFor } from "./can";
import { ROLE_GRANTS } from "./role-grants";

describe("CAPABILITY_CATALOG", () => {
  it("has unique keys and known modules", () => {
    const keys = CAPABILITY_CATALOG.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const c of CAPABILITY_CATALOG) expect(CAPABILITY_MODULES).toContain(c.module);
  });
});

describe("ROLE_GRANTS", () => {
  it("has an entry for every staff role", () => {
    expect(Object.keys(ROLE_GRANTS).sort()).toEqual([...STAFF_ROLES].sort());
  });

  it("grants only keys from the catalog", () => {
    const keys = new Set<string>(CAPABILITY_CATALOG.map((c) => c.key));
    const granted = Object.values(ROLE_GRANTS)
      .flat()
      .filter((grant: string) => grant !== "*")
      .map((grant: string) => grant.split(":")[0]);
    expect(granted.filter((key) => !keys.has(key!))).toEqual([]);
  });
});

describe("can", () => {
  it("lets admin do everything and refuses roles without the grant", () => {
    expect(can("admin", "staff.manage")).toBe(true);
    expect(can("waiter", "staff.manage")).toBe(false);
  });

  it("draws navigation from granted capabilities with a screen", () => {
    expect(screensFor("admin").map((c) => c.screen)).toContain("/admin/staff");
    expect(screensFor("waiter")).toEqual([]);
  });
});
