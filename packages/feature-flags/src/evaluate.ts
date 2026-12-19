import type { FeatureFlagContext, FeatureFlagDefinition, FeatureFlagResolver } from "./contracts";

/**
 * Pure, deterministic evaluation of a boolean flag:
 *
 * 1. A disabled flag, or one outside its window, answers its default.
 * 2. A target for the user wins.
 * 3. Otherwise the first of the user's roles with a target wins.
 * 4. Otherwise the default.
 */
export function evaluateFeatureFlag(
  flag: Omit<FeatureFlagDefinition, "key">,
  context: FeatureFlagContext,
  now: Date,
): boolean {
  if (
    !flag.enabled ||
    (flag.startsAt && flag.startsAt > now) ||
    (flag.endsAt && flag.endsAt <= now)
  ) {
    return flag.defaultValue;
  }
  if (context.userId) {
    const user = flag.targets.find(
      (t) => t.targetType === "user" && t.subjectId === context.userId,
    );
    if (user) return user.value;
  }
  for (const role of context.roles ?? []) {
    const target = flag.targets.find((t) => t.targetType === "role" && t.subjectId === role);
    if (target) return target.value;
  }
  return flag.defaultValue;
}

export interface DefinitionResolverOptions {
  /** The stored definition, or `null` when the flag has none yet. */
  find(key: string): Promise<FeatureFlagDefinition | null>;
  /** The clock; tests pass a fixed one. */
  now: () => Date;
}

/**
 * A resolver over stored definitions. A flag with no stored definition
 * answers the caller's default, so the app's declared defaults hold until an
 * admin changes a flag.
 */
export function createDefinitionResolver(options: DefinitionResolverOptions): FeatureFlagResolver {
  return {
    async isEnabled(key, defaultValue, context) {
      const flag = await options.find(key);
      return flag ? evaluateFeatureFlag(flag, context, options.now()) : defaultValue;
    },
  };
}
