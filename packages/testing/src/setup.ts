import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach } from "vitest";
import { server } from "./msw/server";

/**
 * Vitest `setupFiles` target for component tests (jsdom): jest-dom matchers,
 * the shared MSW server, and the browser APIs jsdom lacks. Adapted from
 * maya-flix `@etm/testing-web`.
 *
 * `server.listen()` runs at module top level, not in `beforeAll`: a client
 * that captures `fetch` when it is constructed (at import time) must see the
 * patched one, and setup files run before the test file's imports.
 */
server.listen({ onUnhandledRequest: "error" });
// `findBy…` and `waitFor` give up after 1 s by default, too soon on a busy computer.
configure({ asyncUtilTimeout: 10_000 });
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

// jsdom has no matchMedia; theme and media-query code reads it.
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

// jsdom has no ResizeObserver; anything that sizes itself from its container
// constructs one on mount. It observes nothing: jsdom lays nothing out.
if (!("ResizeObserver" in globalThis)) {
  class ResizeObserverStub implements ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub;
}

// jsdom has no Pointer Events. Base UI's interactive primitives construct
// PointerEvent and call set/hasPointerCapture in their own click handlers.
if (typeof globalThis.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly isPrimary: boolean;
    constructor(type: string, params: PointerEventInit = {}) {
      super(type, params);
      this.pointerId = params.pointerId ?? 0;
      this.pointerType = params.pointerType ?? "";
      this.isPrimary = params.isPrimary ?? false;
    }
  }
  globalThis.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}
for (const method of ["hasPointerCapture", "setPointerCapture", "releasePointerCapture"]) {
  if (typeof Element !== "undefined" && !(method in Element.prototype)) {
    Object.defineProperty(Element.prototype, method, { value: () => false, writable: true });
  }
}

// jsdom has no scrollIntoView; lists keep the highlighted row visible with it.
if (typeof Element !== "undefined" && typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}
