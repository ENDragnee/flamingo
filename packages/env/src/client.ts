import { createEnv } from "@t3-oss/env-core";
import type { ZodType } from "zod";

type ClientPrefix = "NEXT_PUBLIC_";

/**
 * Mirrors `@t3-oss/env-core`'s own `client` constraint (every key must start
 * with `clientPrefix`) on this wrapper's signature, so a caller gets the same
 * compile-time rejection of a non-`NEXT_PUBLIC_` key that calling `createEnv`
 * directly would give.
 */
type ClientSchema<TClient extends Record<string, ZodType>> = {
  [TKey in keyof TClient]: TKey extends `${ClientPrefix}${string}`
    ? TClient[TKey]
    : `${TKey & string} is not prefixed with NEXT_PUBLIC_.`;
};

/**
 * Creates a validated accessor for BROWSER-EXPOSED env vars only. It cannot
 * hold secrets: every `client` key must start with `NEXT_PUBLIC_`, and
 * `@t3-oss/env-core` throws at start-up if one does not. Next.js inlines only
 * `NEXT_PUBLIC_` vars into client bundles, and only when read as a literal
 * `process.env.NEXT_PUBLIC_X`, so `runtimeEnv` must list each one by name.
 *
 * @example
 * export const env = createClientEnv({
 *   client: { NEXT_PUBLIC_APP_URL: z.url() },
 *   runtimeEnv: { NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL },
 * });
 */
export function createClientEnv<TClient extends Record<string, ZodType>>(config: {
  client: ClientSchema<TClient>;
  runtimeEnv: Record<string, string | boolean | undefined>;
  /** Defaults to true: an unset var and an empty-string var are treated the same. */
  emptyStringAsUndefined?: boolean;
}) {
  // Explicit type arguments keep the return type precise; re-inferring TClient
  // from the cast `client` value below would widen defaulted fields.
  return createEnv<ClientPrefix, NonNullable<unknown>, TClient>({
    clientPrefix: "NEXT_PUBLIC_",
    // createEnv re-checks the prefix with a mapped type over TClient, which
    // TypeScript cannot prove here while TClient is still a type parameter.
    // `ClientSchema<TClient>` already forced that proof on the caller.
    // oxlint-disable-next-line typescript/no-explicit-any -- see comment above
    client: config.client as any,
    runtimeEnv: config.runtimeEnv,
    emptyStringAsUndefined: config.emptyStringAsUndefined ?? true,
  });
}
