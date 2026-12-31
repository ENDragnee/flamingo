/** What this form's own saves did to its serves' versions. */
export interface ServeVersions {
  /** The version to send for a serve that a part of the form holds at `version`. */
  latest: (serveId: string, version: number) => number;
  /** A save of this form took the serve from one version to the next. */
  moved: (serveId: string, from: number, to: number) => void;
}

/**
 * A serve's price and its recipe are saved apart, and each save raises the
 * serve's one version (EPIC-09/D9). Following the form's own saves keeps one
 * part from refusing the other as a lost race. A version someone else moved
 * on from is not followed, so the API still refuses that one (DEC-0020).
 */
export function createServeVersions(): ServeVersions {
  const moves = new Map<string, number>();
  const at = (serveId: string, version: number) => `${serveId}@${version}`;
  return {
    latest: (serveId, version) => {
      let now = version;
      let next = moves.get(at(serveId, now));
      while (next !== undefined) {
        now = next;
        next = moves.get(at(serveId, now));
      }
      return now;
    },
    moved: (serveId, from, to) => {
      if (to > from) moves.set(at(serveId, from), to);
    },
  };
}
