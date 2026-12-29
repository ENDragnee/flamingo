import type { FeatureFlagDefinition } from "@waldo/feature-flags";
import type { Db } from "./client";
import type { Tx } from "./tx";

/** Reads one stored flag with its targets, or `null` when it has no row; through `tx` inside a transaction. */
export function createFeatureFlagStore(db: Db | Tx): {
  find(key: string): Promise<FeatureFlagDefinition | null>;
} {
  return {
    async find(key) {
      const flag = await db.featureFlag.findUnique({ where: { key }, include: { targets: true } });
      if (!flag) return null;
      return {
        key: flag.key,
        enabled: flag.enabled,
        defaultValue: flag.defaultValue,
        startsAt: flag.startsAt,
        endsAt: flag.endsAt,
        targets: flag.targets.map(({ targetType, subjectId, value }) => ({
          targetType,
          subjectId,
          value,
        })),
      };
    },
  };
}
