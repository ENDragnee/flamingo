import {
  FEATURE_FLAG_KEYS,
  FEATURE_FLAGS,
  type FeatureFlagKey,
  type FeatureFlagView,
  type FieldError,
  type UpdateFeatureFlag,
} from "@waldo/contracts";
import { conditionalUpdate, RECORD_CHANGED, withTx, type Prisma, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

const MANAGE = "settings.feature-flag.manage";

/** What a flag answers in this deployment while nothing is stored for it. */
export type DeploymentDefault = (key: FeatureFlagKey) => boolean;

type FlagRow = Prisma.FeatureFlagGetPayload<{ include: { targets: true } }>;

/** Every declared flag with its stored settings, for the admin screen. */
export async function listFeatureFlags(
  ctx: Ctx,
  deploymentDefault: DeploymentDefault,
): Promise<FeatureFlagView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await ctx.db.featureFlag.findMany({ include: { targets: true } });
  return FEATURE_FLAG_KEYS.map((key) =>
    toView(key, deploymentDefault(key), rows.find((row) => row.key === key) ?? null),
  );
}

/**
 * Replaces a flag's settings and targets, and audits the change in the same
 * transaction. Refused with `record_changed` when someone else saved the flag
 * since the caller loaded it (DEC-0020). It applies from each person's next
 * request: the cached flags are cleared once it has committed.
 */
export async function updateFeatureFlag(
  ctx: Ctx,
  deploymentDefault: DeploymentDefault,
  key: FeatureFlagKey,
  input: UpdateFeatureFlag,
): Promise<Result<FeatureFlagView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  const view = (row: FlagRow | null) => toView(key, deploymentDefault(key), row);

  const result = await withTx(ctx.db, async (tx): Promise<Result<FeatureFlagView, DomainError>> => {
    const fields = await unknownSubjects(tx, input.targets);
    if (fields.length > 0) {
      return err({ code: "validation", message: "Some fields are not valid", fields });
    }

    const before = await tx.featureFlag.findUnique({ where: { key }, include: { targets: true } });
    const data = {
      enabled: input.enabled,
      defaultValue: input.defaultValue,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      updatedById: ctx.actor.id,
    };
    if (input.version === null) {
      const created = await tx.featureFlag.createMany({
        data: [{ key, ...data }],
        skipDuplicates: true,
      });
      if (created.count === 0) return err(RECORD_CHANGED);
    } else {
      const updated = await conditionalUpdate(tx.featureFlag, {
        where: { key, version: input.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (!updated.ok) return updated;
    }
    await tx.featureFlagTarget.deleteMany({ where: { flagKey: key } });
    await tx.featureFlagTarget.createMany({
      data: input.targets.map((target) => ({ id: newId(), flagKey: key, ...target })),
    });

    const after = await tx.featureFlag.findUniqueOrThrow({
      where: { key },
      include: { targets: true },
    });
    await ctx.audit.inTransaction(tx, {
      action: "feature-flag.changed",
      target: { type: "feature-flag", id: key, label: FEATURE_FLAGS[key].description },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: view(before).stored,
      after: view(after).stored,
      request: ctx.request,
    });
    return ok(view(after));
  });
  // Committed: everyone's cached flags go, so each next request reads them.
  if (result.ok) await ctx.cache.invalidate({ kind: "feature-flags" });
  return result;
}

/** Targets that name no existing role or account, as field errors. */
async function unknownSubjects(
  tx: Tx,
  targets: UpdateFeatureFlag["targets"],
): Promise<FieldError[]> {
  const ids = (type: "user" | "role") =>
    targets.filter((target) => target.targetType === type).map((target) => target.subjectId);
  const [roles, users] = [
    await tx.role.findMany({ where: { key: { in: ids("role") } }, select: { key: true } }),
    await tx.user.findMany({
      where: { id: { in: ids("user").filter(isUuid) } },
      select: { id: true },
    }),
  ];
  const known = {
    role: new Set(roles.map((role) => role.key)),
    user: new Set(users.map((user) => user.id)),
  };
  return targets.flatMap(({ targetType, subjectId }, index) =>
    known[targetType].has(subjectId)
      ? []
      : [{ field: `targets.${index}.subjectId`, messages: [`No such ${targetType}`] }],
  );
}

function toView(
  key: FeatureFlagKey,
  deploymentDefault: boolean,
  row: FlagRow | null,
): FeatureFlagView {
  return {
    key,
    description: FEATURE_FLAGS[key].description,
    deploymentDefault,
    stored: row && {
      enabled: row.enabled,
      defaultValue: row.defaultValue,
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      version: row.version,
      targets: row.targets
        .map(({ targetType, subjectId, value }) => ({ targetType, subjectId, value }))
        .toSorted((a, b) => a.subjectId.localeCompare(b.subjectId)),
    },
  };
}
