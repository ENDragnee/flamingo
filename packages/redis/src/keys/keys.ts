import { RedisKeyError } from "../client/errors";

/**
 * The only file in the repo that builds a Redis key string.
 *
 * Strict centralized key construction rule: a keyspace assembled from template literals at call sites cannot
 * be inventoried, cannot be migrated, and cannot be given a consistent prefix
 * when someone points staging at the wrong instance.
 */

/**
 * Every namespace in use. Registering one here before using it is what makes
 * this list double as the inventory an ops runbook needs.
 */
export const NAMESPACES = [
  "cache",
  "ratelimit",
  "session",
  "lock",
  "pubsub",
  "health",
  "idempotency",
] as const;

export type Namespace = (typeof NAMESPACES)[number];

declare const KEY_BRAND: unique symbol;
declare const CHANNEL_BRAND: unique symbol;

/** A fully-qualified key. Only `KeyBuilder` can produce one. */
export type Key = string & { readonly [KEY_BRAND]: "cdr-redis-key" };
/** A fully-qualified pub/sub channel. */
export type Channel = string & { readonly [CHANNEL_BRAND]: "cdr-redis-channel" };

/**
 * A Cluster hash tag. Every key carrying the same tag lands in one slot, which
 * is what keeps multi-key and Lua operations legal after a future migration to
 * Cluster. Retrofitting these means migrating the whole keyspace, so they go in
 * from the start even though this deployment runs a single node.
 */
export interface HashTag {
  readonly hashTag: string;
}

export type KeySegment = string | number | HashTag;

export interface KeyBuilderConfig {
  /** Product prefix, conventionally `cdr`. */
  prefix: string;
  /**
   * Environment slice. Present in every key because one instance serving
   * staging and production by accident is a data-corruption incident, not a
   * naming inconvenience.
   */
  environment: string;
}

export interface KeyBuilder {
  /** The `<prefix>:<environment>` every key starts with. */
  readonly root: string;
  key(namespace: Namespace, ...segments: KeySegment[]): Key;
  channel(...segments: KeySegment[]): Channel;
  /** Hash-tag segment for an organization-scoped key. */
  org(organizationId: string): HashTag;
  /** The set holding the keys tagged `tag`, used by `cache.delByTag`. */
  tagSet(tag: string): Key;
  /** The namespace a key belongs to — what telemetry reports instead of the key. */
  namespaceOf(key: string): string;
}

const SEGMENT_PATTERN = /^[A-Za-z0-9_.:@+=-]+$/;
/** Keys this long are a bug, and long keys cost memory on every entry. */
const MAX_KEY_LENGTH = 512;

export function createKeyBuilder(config: KeyBuilderConfig): KeyBuilder {
  const prefix = requireSimple("prefix", config.prefix);
  const environment = requireSimple("environment", config.environment);
  const root = `${prefix}:${environment}`;

  function render(parts: readonly string[]): string {
    const key = parts.join(":");
    if (key.length > MAX_KEY_LENGTH) {
      throw new RedisKeyError(`Key exceeds ${MAX_KEY_LENGTH} characters: ${key.slice(0, 64)}…`);
    }
    return key;
  }

  return {
    root,

    key(namespace, ...segments) {
      if (!NAMESPACES.includes(namespace)) {
        throw new RedisKeyError(
          `Unknown namespace "${namespace}". Register it in NAMESPACES first.`,
        );
      }
      if (segments.length === 0) {
        throw new RedisKeyError(`Namespace "${namespace}" needs a key suffix`);
      }
      return render([root, namespace, ...segments.map(segment)]) as Key;
    },

    channel(...segments) {
      if (segments.length === 0) {
        throw new RedisKeyError("A channel needs at least one segment");
      }
      return render([root, "pubsub", ...segments.map(segment)]) as Channel;
    },

    org(organizationId) {
      return {
        hashTag: `org:${requireSimple("organizationId", organizationId)}`,
      };
    },

    tagSet(tag) {
      return render([root, "cache", "__tag", segment(tag)]) as Key;
    },

    namespaceOf(key) {
      if (!key.startsWith(`${root}:`)) return "unknown";
      return key.slice(root.length + 1).split(":")[0] ?? "unknown";
    },
  };
}

function segment(value: KeySegment): string {
  if (typeof value === "object") return `{${requireSimple("hashTag", value.hashTag)}}`;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RedisKeyError(`Key segment is not a finite number: ${value}`);
    }
    return String(value);
  }
  return requireSimple("segment", value);
}

/**
 * Rejects anything that would make a key unusable — whitespace, newlines,
 * braces, empties. Not a security boundary (the protocol is length-prefixed,
 * so a key cannot inject a command) but a keyspace that survives grep, a
 * runbook and `SCAN --pattern` is worth enforcing at the one place keys are
 * built.
 */
function requireSimple(label: string, value: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new RedisKeyError(`${label} must be a non-empty string`);
  }
  if (!SEGMENT_PATTERN.test(value)) {
    throw new RedisKeyError(
      `${label} contains characters that are not allowed in a key: "${value}"`,
    );
  }
  return value;
}
