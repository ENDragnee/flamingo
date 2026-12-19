# @waldo/feature-flags

Boolean feature flags with user and role targets, ported from maya-flix's `@etm/feature-flags` (DEC-0026). No storage, framework or environment variables: the app supplies the stored flags.

| Entry                         | Holds                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `@waldo/feature-flags`        | `evaluateFeatureFlag`, `createDefinitionResolver`, `featureFlagKeySchema`, the types         |
| `@waldo/feature-flags/server` | `createFeatureFlagRuntime`: an OpenFeature server provider over a resolver, and a client     |
| `@waldo/feature-flags/web`    | `EffectiveFlagsWebProvider`: an OpenFeature web provider over the flags the server evaluated |

```ts
const { client } = createFeatureFlagRuntime({
  domain: "my-app",
  resolver: createDefinitionResolver({ find: (key) => store.find(key), now: () => new Date() }),
});
await client.isEnabled("stock", false, { userId, roles });
```

Evaluation order:

1. A disabled flag, or one outside its `startsAt`/`endsAt` window, answers its default.
2. A target for the user wins.
3. Otherwise the first of the user's roles with a target wins.
4. Otherwise the default. A flag with no stored definition answers the caller's default.

Flamingo's store is `createFeatureFlagStore(db)` in `@waldo/db`; ARCH-006 §9 describes how it is used.
