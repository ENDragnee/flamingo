import type { FeatureFlagKey, UpdateFeatureFlag } from "@waldo/contracts";
import { conditionalUpdate, type Db, type Prisma, type RecordChanged, type Tx } from "@waldo/db";
import { isUuid, newId, type Result } from "@waldo/shared";
import type { KnownSubjects } from "../domain/feature-flags";

export type FlagRow = Prisma.FeatureFlagGetPayload<{ include: { targets: true } }>;

/** A flag's stored settings, as a write sets them. */
export type FlagSettings = Pick<
  UpdateFeatureFlag,
  "enabled" | "defaultValue" | "startsAt" | "endsAt"
> & { updatedById: string };

/** Every stored flag with its targets. */
export function flagRows(db: Db | Tx): Promise<FlagRow[]> {
  return db.featureFlag.findMany({ include: { targets: true } });
}

/** One stored flag with its targets, or `null` while nothing is stored for it. */
export function findFlag(db: Db | Tx, key: FeatureFlagKey): Promise<FlagRow | null> {
  return db.featureFlag.findUnique({ where: { key }, include: { targets: true } });
}

export function getFlag(db: Db | Tx, key: FeatureFlagKey): Promise<FlagRow> {
  return db.featureFlag.findUniqueOrThrow({ where: { key }, include: { targets: true } });
}

/** Stores a flag for the first time; `false` when someone stored it first. */
export async function insertFlag(
  tx: Tx,
  key: FeatureFlagKey,
  settings: FlagSettings,
): Promise<boolean> {
  const created = await tx.featureFlag.createMany({
    data: [{ key, ...settings }],
    skipDuplicates: true,
  });
  return created.count > 0;
}

/** Saves a stored flag while it still has `version`, and bumps the version. */
export function updateFlag(
  tx: Tx,
  key: FeatureFlagKey,
  version: number,
  settings: FlagSettings,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.featureFlag, {
    where: { key, version },
    data: { ...settings, version: { increment: 1 } },
  });
}

/** Replaces a flag's targets. */
export async function replaceTargets(
  tx: Tx,
  key: FeatureFlagKey,
  targets: UpdateFeatureFlag["targets"],
): Promise<void> {
  await tx.featureFlagTarget.deleteMany({ where: { flagKey: key } });
  await tx.featureFlagTarget.createMany({
    data: targets.map((target) => ({ id: newId(), flagKey: key, ...target })),
  });
}

/** Which of these role keys and account ids exist. */
export async function knownSubjects(
  tx: Tx,
  ids: { role: readonly string[]; user: readonly string[] },
): Promise<KnownSubjects> {
  const [roles, users] = [
    await tx.role.findMany({ where: { key: { in: [...ids.role] } }, select: { key: true } }),
    await tx.user.findMany({
      where: { id: { in: ids.user.filter(isUuid) } },
      select: { id: true },
    }),
  ];
  return {
    role: new Set(roles.map((role) => role.key)),
    user: new Set(users.map((user) => user.id)),
  };
}
