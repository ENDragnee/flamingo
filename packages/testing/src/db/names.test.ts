import { describe, expect, it } from "vitest";
import { namespacedPrefix, templateName, workerName } from "./names";

describe("test database names", () => {
  it("are unchanged without a namespace", () => {
    for (const namespace of [undefined, ""]) {
      const prefix = namespacedPrefix("waldo_db", namespace);
      expect([templateName(prefix), workerName(prefix, "3")]).toEqual([
        "waldo_db_template",
        "waldo_db_w3",
      ]);
    }
  });

  it("carry the namespace in the template and every worker's name", () => {
    const prefix = namespacedPrefix("waldo_db", "menu");
    expect([templateName(prefix), workerName(prefix, "1")]).toEqual([
      "waldo_db_menu_template",
      "waldo_db_menu_w1",
    ]);
  });

  it("fit the identifier limit with the longest namespace", () => {
    const prefix = namespacedPrefix("waldo_auth", "a".repeat(20));
    expect(templateName(prefix)).toHaveLength(40);
    expect(workerName(prefix, "16")).toBe(`waldo_auth_${"a".repeat(20)}_w16`);
  });

  it("refuse a namespace that is too long or not lowercase letters, digits and _", () => {
    for (const namespace of ["a".repeat(21), "Menu", "menu-lane", "x;drop"]) {
      expect(() => namespacedPrefix("waldo_db", namespace)).toThrow(/TEST_DATABASE_NAMESPACE/);
    }
  });
});
