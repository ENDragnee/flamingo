import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTheme, THEME_SCRIPT, THEME_STORAGE_KEY } from "./theme";

function stubSystem(prefersDark: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: prefersDark && query === "(prefers-color-scheme: dark)",
  }));
}

function runScript() {
  // The same text the server puts in <head>.
  new Function(THEME_SCRIPT)();
  return document.documentElement.getAttribute("data-theme");
}

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

describe("resolveTheme", () => {
  it("keeps a saved choice over the device's setting", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("follows the device when nothing valid is saved", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme("purple", false)).toBe("light");
  });
});

describe("THEME_SCRIPT", () => {
  it("applies the saved choice", () => {
    stubSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(runScript()).toBe("dark");
  });

  it("follows the device when nothing is saved", () => {
    stubSystem(true);
    expect(runScript()).toBe("dark");
    stubSystem(false);
    expect(runScript()).toBe("light");
  });

  it("ignores a value it does not know", () => {
    stubSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, "purple");
    expect(runScript()).toBe("light");
  });
});
