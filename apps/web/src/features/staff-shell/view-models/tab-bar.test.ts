import { describe, expect, it } from "vitest";
import { splitTabBar } from "./tab-bar";

const screens = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `/s${i}` }));

describe("splitTabBar", () => {
  it("shows every screen as a tab when there are four or fewer", () => {
    expect(splitTabBar(screens(1))).toEqual({ tabs: screens(1), more: [] });
    expect(splitTabBar(screens(4))).toEqual({ tabs: screens(4), more: [] });
  });

  it("puts the screens after the fourth under More", () => {
    const { tabs, more } = splitTabBar(screens(11));
    expect(tabs.map((s) => s.path)).toEqual(["/s0", "/s1", "/s2", "/s3"]);
    expect(more.map((s) => s.path)).toEqual(
      screens(11)
        .slice(4)
        .map((s) => s.path),
    );
  });

  it("puts optional later screens after the others", () => {
    const { tabs, more } = splitTabBar([{ path: "/admin/roster" }, ...screens(4)]);
    expect(tabs).toEqual(screens(4));
    expect(more).toEqual([{ path: "/admin/roster" }]);
  });
});
