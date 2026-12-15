/**
 * How a value becomes bytes, and how it survives a deploy that changes its
 * shape.
 *
 * Every stored value is wrapped in `{ v, d }`. The version is what turns "we
 * changed the cached shape and every replica now throws on a stale entry" into
 * an ordinary miss: a mismatched `v` decodes to `undefined`, and the caller
 * reloads. Bumping it is the whole invalidation strategy for a shape change —
 * no scan, no flush, no coordinated deploy.
 */

export interface Codec<T> {
  encode(value: T): string;
  /** `undefined` means "treat as absent": wrong version, corrupt, or rejected. */
  decode(raw: string): T | undefined;
}

export interface JsonCodecOptions<T> {
  /**
   * Bump whenever the stored shape changes in a way an old entry would break.
   * Defaults to 1.
   */
  version?: number;
  /**
   * Optional validator — a zod schema's `parse`, typically. Without it the
   * decoded value is trusted to match `T`, which is fine for a value this
   * process wrote and not fine for anything a schema change can outrun.
   */
  parse?: (value: unknown) => T;
}

interface Envelope {
  v: number;
  d: unknown;
}

export function jsonCodec<T>(options: JsonCodecOptions<T> = {}): Codec<T> {
  const version = options.version ?? 1;

  return {
    encode(value) {
      return JSON.stringify({ v: version, d: value } satisfies Envelope);
    },

    decode(raw) {
      let envelope: unknown;
      try {
        envelope = JSON.parse(raw);
      } catch {
        // Not an error worth propagating: a value we cannot read is a value we
        // do not have.
        return undefined;
      }

      if (
        typeof envelope !== "object" ||
        envelope === null ||
        !("v" in envelope) ||
        !("d" in envelope)
      ) {
        return undefined;
      }

      const { v, d } = envelope as Envelope;
      if (v !== version) return undefined;

      if (!options.parse) return d as T;

      try {
        return options.parse(d);
      } catch {
        return undefined;
      }
    },
  };
}

/**
 * The codec a call site gets when it passes none: the versioned JSON envelope.
 *
 * A function rather than a shared constant so it types at the caller's `T`
 * without a cast — the envelope is shape-agnostic, and one small allocation
 * per call is nothing beside a network round trip.
 */
export function codecFor<T>(codec?: Codec<T>): Codec<T> {
  return codec ?? jsonCodec<T>();
}

/**
 * For values that are already strings and gain nothing from an envelope —
 * a session token blob, an opaque id. Versionless by definition, so a shape
 * change needs a new key rather than a new version.
 */
export const rawCodec: Codec<string> = {
  encode: (value) => value,
  decode: (raw) => raw,
};
