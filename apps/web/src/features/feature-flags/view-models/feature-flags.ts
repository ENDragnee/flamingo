import { MODULES } from "@waldo/capabilities";
import {
  ApiError,
  type FeatureFlag,
  type FeatureFlagTarget,
  type UpdateFeatureFlag,
} from "@waldo/api-client";

/**
 * What the editor of one flag holds. The window is in the browser's own time,
 * as `<input type="datetime-local">` gives it; empty for no limit.
 */
export interface FlagForm {
  /** Off: everyone gets `defaultValue`; the targets and the window are ignored. */
  enabled: boolean;
  defaultValue: boolean;
  startsAt: string;
  endsAt: string;
  targets: FeatureFlagTarget[];
  /** The version loaded, sent back for the version check; `null` while nothing is stored. */
  version: number | null;
}

/** Someone a target can name: a role or a staff member. */
export interface Subject {
  id: string;
  name: string;
}

/** The names the screen shows targets by. */
export interface SubjectNames {
  roles: readonly Subject[];
  users: readonly Subject[];
}

export const WINDOW_BACKWARDS = "The end must be after the start";
export const ALREADY_LISTED = "Already listed";
export const CHANGED_ELSEWHERE =
  "Someone else changed this flag since the page loaded. Reload the page to see it.";
export const SERVER_UNREACHABLE = "Can't reach the server. Check the connection, then try again.";
export const SAVE_FAILED = "Couldn't save. Try again.";

/** The message for a save the server refused, or one that never reached it. */
export function saveErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return SAVE_FAILED;
  if (error.code === "record_changed") return CHANGED_ELSEWHERE;
  if (error.status === 0) return SERVER_UNREACHABLE;
  return error.message || SAVE_FAILED;
}

/** The editor for `flag`: its stored settings, or the deployment default with no targets. */
export function formFromFlag(flag: FeatureFlag): FlagForm {
  const { stored } = flag;
  if (!stored) {
    return {
      enabled: true,
      defaultValue: flag.deploymentDefault,
      startsAt: "",
      endsAt: "",
      targets: [],
      version: null,
    };
  }
  return {
    enabled: stored.enabled,
    defaultValue: stored.defaultValue,
    startsAt: stored.startsAt ? toLocalInput(stored.startsAt) : "",
    endsAt: stored.endsAt ? toLocalInput(stored.endsAt) : "",
    targets: [...stored.targets],
    version: stored.version,
  };
}

/** What `PUT /api/v1/feature-flags/{key}` takes for this form. */
export function updateFromForm(form: FlagForm): UpdateFeatureFlag {
  return {
    enabled: form.enabled,
    defaultValue: form.defaultValue,
    startsAt: form.startsAt ? fromLocalInput(form.startsAt) : null,
    endsAt: form.endsAt ? fromLocalInput(form.endsAt) : null,
    targets: form.targets,
    version: form.version,
  };
}

/** What is wrong with the form before it is saved, or `null`. The server checks again. */
export function formProblem(form: FlagForm): string | null {
  if (form.startsAt && form.endsAt && Date.parse(form.endsAt) <= Date.parse(form.startsAt)) {
    return WINDOW_BACKWARDS;
  }
  return null;
}

/** The targets with `target` added, or the reason it cannot be: one per role or person. */
export function withTarget(
  targets: readonly FeatureFlagTarget[],
  target: FeatureFlagTarget,
): FeatureFlagTarget[] | string {
  const listed = targets.some(
    (t) => t.targetType === target.targetType && t.subjectId === target.subjectId,
  );
  return listed ? ALREADY_LISTED : [...targets, target];
}

/** The targets without the one for `targetType` and `subjectId`. */
export function withoutTarget(
  targets: readonly FeatureFlagTarget[],
  targetType: FeatureFlagTarget["targetType"],
  subjectId: string,
): FeatureFlagTarget[] {
  return targets.filter((t) => !(t.targetType === targetType && t.subjectId === subjectId));
}

/** The name a target is shown by: the role's or the person's, or the stored id when neither is known. */
export function subjectName(target: FeatureFlagTarget, names: SubjectNames): string {
  const list = target.targetType === "role" ? names.roles : names.users;
  return list.find((subject) => subject.id === target.subjectId)?.name ?? target.subjectId;
}

const onOff = (value: boolean) => (value ? "On" : "Off");

/** One line saying what the flag answers now, as stored. */
export function flagSummary(flag: FeatureFlag): string {
  const { stored } = flag;
  if (!stored) return `${onOff(flag.deploymentDefault)} for everyone (the default)`;
  if (!stored.enabled) return `${onOff(stored.defaultValue)} for everyone`;
  const count = stored.targets.length;
  if (count === 0) return `${onOff(stored.defaultValue)} for everyone`;
  const targets = `${count} ${count === 1 ? "target" : "targets"}`;
  const window = stored.startsAt || stored.endsAt ? ", within a window" : "";
  return `${onOff(stored.defaultValue)} by default, ${targets}${window}`;
}

/** `2026-12-22T09:30:00.000Z` as `2026-12-22T12:30` in the browser's time zone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** A `datetime-local` value, read in the browser's time zone, as an ISO instant. */
export function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}

/** The name of the module the flag switches (`stock` → "Stock"), or `undefined` when it switches none. */
export function moduleOfFlag(key: string): string | undefined {
  return Object.values(MODULES).find(
    (definition) => "flag" in definition && definition.flag === key,
  )?.name;
}

/** The name a flag is shown by: its module's, or its key. */
export function flagLabel(key: string): string {
  return moduleOfFlag(key) ?? key;
}

/** The modules no flag switches: always on, listed for reference. */
export function requiredModules(): string[] {
  return Object.values(MODULES)
    .filter((definition) => !("flag" in definition))
    .map((definition) => definition.name);
}
