import { defineConfig } from "tsdown";

export default defineConfig({
  // Two entries: the provider-neutral port with the settlement rules and the
  // simulated provider, and the contract suite plus the fake provider that
  // every adapter's tests use (`@waldo/payments/testing`).
  entry: ["./src/index.ts", "./src/testing/index.ts"],
  format: "esm",
  dts: true,
  clean: true,
  // The contract suite registers its cases with the consumer's vitest, so it
  // is never bundled.
  deps: { neverBundle: [/^vitest($|\/)/] },
});
