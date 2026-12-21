import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseTheme, chosenTheme, resolveTheme, THEME_SCRIPT, THEME_STORAGE_KEY } from "./theme";

function stubSystem(prefersDark: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: prefersDark && query === "(prefers-color-scheme: dark)",
  }));
}

function blockStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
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
  vi.restoreAllMocks();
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

  it("still follows the device when storage is blocked", () => {
    stubSystem(true);
    blockStorage();
    expect(runScript()).toBe("dark");
  });

  it("ignores a value it does not know", () => {
    stubSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, "purple");
    expect(runScript()).toBe("light");
  });
});

describe("chosenTheme", () => {
  it("is the saved choice", () => {
    chooseTheme("dark");
    expect(chosenTheme()).toBe("dark");
  });

  it("is null again once the saved choice is cleared", () => {
    chooseTheme("dark");
    localStorage.removeItem(THEME_STORAGE_KEY);
    expect(chosenTheme()).toBeNull();
  });

  it("prefers a choice that could not be saved over an older saved one", () => {
    chooseTheme("light");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    chooseTheme("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(chosenTheme()).toBe("dark");
  });

  it("keeps a choice made on this page when storage is blocked", () => {
    blockStorage();
    chooseTheme("light");
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(chosenTheme()).toBe("light");
  });
});
