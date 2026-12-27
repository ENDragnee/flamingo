import {
  FEATURE_FLAG_KEYS,
  FEATURE_FLAGS,
  type FeatureFlagKey,
  type FeatureFlagView,
  type UpdateFeatureFlag,
} from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { subjectsOf, unknownTargetFields } from "../domain/feature-flags";
import {
  findFlag,
  flagRows,
  getFlag,
  insertFlag,
  knownSubjects,
  replaceTargets,
  updateFlag,
  type FlagRow,
} from "../repositories/feature-flags";

const MANAGE = "settings.feature-flag.manage";

/** What a flag answers in this deployment while nothing is stored for it. */
export type DeploymentDefault = (key: FeatureFlagKey) => boolean;

/** Every declared flag with its stored settings, for the admin screen. */
export async function listFeatureFlags(
  ctx: Ctx,
  deploymentDefault: DeploymentDefault,
): Promise<FeatureFlagView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await flagRows(ctx.db);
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
    const known = await knownSubjects(tx, {
      role: subjectsOf(input.targets, "role"),
      user: subjectsOf(input.targets, "user"),
    });
    const fields = unknownTargetFields(input.targets, known);
    if (fields.length > 0) {
      return err({ code: "validation", message: "Some fields are not valid", fields });
    }

    const before = await findFlag(tx, key);
    const settings = {
      enabled: input.enabled,
      defaultValue: input.defaultValue,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      updatedById: ctx.actor.id,
    };
    if (input.version === null) {
      if (!(await insertFlag(tx, key, settings))) return err(RECORD_CHANGED);
    } else {
      const updated = await updateFlag(tx, key, input.version, settings);
      if (!updated.ok) return updated;
    }
    await replaceTargets(tx, key, input.targets);

    const after = await getFlag(tx, key);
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
