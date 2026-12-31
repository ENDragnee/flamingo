import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEVICE_THEME_SCRIPT, THEME_STORAGE_KEY } from "@/shared/theme";
import { ThemeScript } from "@/shared/theme-script.client";
import { DeviceTheme } from "./device-theme.client";

let dark = false;
const listeners = new Set<() => void>();

function setDevice(next: boolean) {
  dark = next;
  for (const listener of listeners) listener();
}

const theme = () => document.documentElement.getAttribute("data-theme");

beforeEach(() => {
  dark = false;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return dark;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
});

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

it("follows the device over a staff member's saved choice, and gives it back on leaving", () => {
  localStorage.setItem(THEME_STORAGE_KEY, "dark");
  // As the root layout and the public one draw them.
  const page = (guest: boolean) => (
    <>
      <ThemeScript />
      {guest && <DeviceTheme />}
    </>
  );
  const { rerender } = render(page(true));
  expect(theme()).toBe("light");

  act(() => setDevice(true));
  expect(theme()).toBe("dark");
  act(() => setDevice(false));
  expect(theme()).toBe("light");

  rerender(page(false));
  expect(theme()).toBe("dark");
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
});

it("sets the device's theme before the page is drawn", () => {
  localStorage.setItem(THEME_STORAGE_KEY, "light");
  dark = true;
  // The same text the server puts in the page.
  new Function(DEVICE_THEME_SCRIPT)();
  expect(theme()).toBe("dark");
});
