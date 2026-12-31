import { ApiError } from "@waldo/api-client";
import { refusalOf, SERVER_UNREACHABLE, SIGNED_OUT } from "./api-refusal";

/** Why a read with filters got no answer, in the API's own words where it has some (EPIC-07/D16). */
export interface ReadRefusal<F extends string> {
  message: string;
  /** The words again, for the filter they are about. */
  fields: Partial<Record<F, string>>;
}

/**
 * `otherwise` is said when the API gave no reason that staff can act on.
 * `filters` are the ones the screen can put a message at.
 */
export function readRefusalOf<F extends string>(
  error: unknown,
  otherwise: string,
  filters: readonly F[],
): ReadRefusal<F> {
  const say = (message: string): ReadRefusal<F> => ({ message, fields: {} });
  if (!(error instanceof ApiError)) return say(otherwise);
  if (error.status === 0) return say(SERVER_UNREACHABLE);
  switch (error.code) {
    case "unauthenticated":
      return say(SIGNED_OUT);
    // It took too long; the API says what to do.
    case "unavailable":
    case "not_found":
      return say(error.message || otherwise);
    case "validation": {
      const { message, fields } = refusalOf(error, { changedElsewhere: "", notFound: "" });
      return {
        message: Object.values(fields)[0] ?? message,
        fields: Object.fromEntries(
          Object.entries(fields).filter(([field]) =>
            (filters as readonly string[]).includes(field),
          ),
        ) as Partial<Record<F, string>>,
      };
    }
    default:
      return say(otherwise);
  }
}
