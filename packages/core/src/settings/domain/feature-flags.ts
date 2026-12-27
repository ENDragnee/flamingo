import type { FieldError, UpdateFeatureFlag } from "@waldo/contracts";

type Target = UpdateFeatureFlag["targets"][number];

/** The roles and accounts that exist, out of those a flag's targets name. */
export interface KnownSubjects {
  role: ReadonlySet<string>;
  user: ReadonlySet<string>;
}

/** The subject ids the targets name, by kind. */
export function subjectsOf(targets: readonly Target[], type: Target["targetType"]): string[] {
  return targets.filter((target) => target.targetType === type).map((target) => target.subjectId);
}

/** Targets that name no existing role or account, as field errors. */
export function unknownTargetFields(
  targets: readonly Target[],
  known: KnownSubjects,
): FieldError[] {
  return targets.flatMap(({ targetType, subjectId }, index) =>
    known[targetType].has(subjectId)
      ? []
      : [{ field: `targets.${index}.subjectId`, messages: [`No such ${targetType}`] }],
  );
}
