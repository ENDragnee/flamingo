import type { AuditJson } from "./types";

/** One field that differs between an audit record's `before` and `after`. */
export interface AuditFieldChange {
  /**
   * Dot-joined object path (`meta.seo.slug`). Empty when a side is not an
   * object, so the whole value is the change.
   */
  path: string;
  /** `null` when the field was absent before (`kind: "added"`). */
  before: AuditJson | null;
  /** `null` when the field is absent after (`kind: "removed"`). */
  after: AuditJson | null;
  kind: "added" | "removed" | "changed";
}

export interface AuditDiff {
  changes: AuditFieldChange[];
  /** `true` when `maxChanges` or `maxDepth` cut the list short. */
  truncated: boolean;
}

export interface AuditDiffOptions {
  /** Most changes returned. Default 50. */
  maxChanges?: number;
  /**
   * Deepest object path followed. A differing object at this depth is
   * reported whole, and the list is marked truncated. Default 4.
   */
  maxDepth?: number;
}

type AuditObject = { [key: string]: AuditJson };

/**
 * Field-by-field list of what a recorded mutation changed.
 *
 * Computed at read time from the stored `before`/`after`; nothing new is
 * written to the audit table. Objects are walked key by key, arrays are compared
 * as whole values, and two values are equal when their `JSON.stringify` is.
 * Values are returned as stored: a `[REDACTED]` side stays masked, and is a
 * change only when the other side differs from it.
 *
 * A `null` side counts as an empty object when the other is an object, so a
 * create lists every field as added and a delete lists every field as removed.
 */
export function diffAuditValues(
  before: AuditJson | null | undefined,
  after: AuditJson | null | undefined,
  options: AuditDiffOptions = {},
): AuditDiff {
  const maxChanges = options.maxChanges ?? 50;
  const maxDepth = options.maxDepth ?? 4;
  const state: AuditDiff = { changes: [], truncated: false };
  const left = before ?? null;
  const right = after ?? null;

  const leftObject = isObject(left) ? left : left === null && isObject(right) ? {} : null;
  const rightObject = isObject(right) ? right : right === null && isObject(left) ? {} : null;

  if (leftObject && rightObject) {
    walk(leftObject, rightObject, [], 1, { maxChanges, maxDepth }, state);
  } else if (!equal(left, right)) {
    push(state, maxChanges, { path: "", before: left, after: right, kind: "changed" });
  }

  return state;
}

function walk(
  before: AuditObject,
  after: AuditObject,
  prefix: readonly string[],
  depth: number,
  limits: Required<AuditDiffOptions>,
  state: AuditDiff,
): void {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];

  for (const key of keys) {
    if (state.changes.length >= limits.maxChanges && state.truncated) return;

    const inBefore = Object.hasOwn(before, key);
    const inAfter = Object.hasOwn(after, key);
    const left = inBefore ? (before[key] ?? null) : null;
    const right = inAfter ? (after[key] ?? null) : null;
    const path = [...prefix, key];

    if (!inBefore) {
      push(state, limits.maxChanges, {
        path: path.join("."),
        before: null,
        after: right,
        kind: "added",
      });
      continue;
    }
    if (!inAfter) {
      push(state, limits.maxChanges, {
        path: path.join("."),
        before: left,
        after: null,
        kind: "removed",
      });
      continue;
    }
    if (equal(left, right)) continue;

    if (isObject(left) && isObject(right)) {
      if (depth < limits.maxDepth) {
        walk(left, right, path, depth + 1, limits, state);
        continue;
      }
      // Reported whole, so the reader knows there is more below this path.
      push(state, limits.maxChanges, {
        path: path.join("."),
        before: left,
        after: right,
        kind: "changed",
      });
      state.truncated = true;
      continue;
    }

    push(state, limits.maxChanges, {
      path: path.join("."),
      before: left,
      after: right,
      kind: "changed",
    });
  }
}

function push(state: AuditDiff, maxChanges: number, change: AuditFieldChange): void {
  if (state.changes.length >= maxChanges) {
    state.truncated = true;
    return;
  }
  state.changes.push(change);
}

function equal(left: AuditJson | null, right: AuditJson | null): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isObject(value: AuditJson | null): value is AuditObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
