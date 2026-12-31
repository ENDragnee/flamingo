import type { TableQrCode } from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";

export const CODES_PATH = "/admin/tables/qr-codes";
export const codePath = (tableId: string) => `${CODES_PATH}/${encodeURIComponent(tableId)}`;

/** A table's code as the page knows it, without the code itself. */
export interface CodeState {
  id: string;
  label: string;
  /** Changes only with the code; `version` also with the table's other details. */
  issuedAt: string;
  version: number;
}

/** Why a replacement has to be looked up: no answer came, or the table was changed or removed. */
export type Doubt = "unanswered" | "changed";

/** What became of a replacement. */
export type Outcome =
  /** `now` is the table's code as it is, and `text` what to say about it. */
  | { kind: "known"; good: boolean; text: string; now: CodeState }
  | { kind: "removed"; text: string }
  /** The codes could not be read, so the one on the page may be out of date. */
  | { kind: "unknown"; doubt: Doubt; since: CodeState; text: string };

export const codeState = ({ id, label, qrIssuedAt, version }: TableQrCode): CodeState => ({
  id,
  label,
  issuedAt: qrIssuedAt,
  version,
});

/** At the address of a table that is not on the floor. */
export const removedOrUnknown = "This table has been removed, so it has no code that works.";

export const removedText = (label: string) =>
  `Table ${label} has been removed, so its code no longer works.`;

export const replaced = (now: CodeState): Outcome => ({
  kind: "known",
  good: true,
  text: `${now.label} has a new code. Print it and put it on the table: the old one no longer works.`,
  now,
});

/** What happened, from the table's code before (`since`) and `now`; none when the table is gone. */
export function whatHappened(since: CodeState, now: CodeState | undefined, doubt: Doubt): Outcome {
  if (!now) return { kind: "removed", text: removedText(since.label) };
  const isNew = now.issuedAt !== since.issuedAt;
  if (doubt === "unanswered") {
    return isNew
      ? replaced(now)
      : {
          kind: "known",
          good: false,
          text: `The connection was lost and the code for ${now.label} was not replaced. The printed one still works. Try again.`,
          now,
        };
  }
  return {
    kind: "known",
    good: false,
    text: isNew
      ? `Someone else has just replaced the code for ${now.label}. This is the new one. Replace it again only if you need to.`
      : `Someone else has just changed table ${now.label}, so its code was not replaced. The printed one still works. Replace it if you still want to.`,
    now,
  };
}

/** The codes could not be read either. */
export const cannotTell = (since: CodeState, doubt: Doubt): Outcome => ({
  kind: "unknown",
  doubt,
  since,
  text:
    doubt === "unanswered"
      ? `The connection was lost, so we can't tell whether the code for ${since.label} was replaced. Check before you print it.`
      : `Someone else has just changed table ${since.label}, so its code was not replaced by you. Couldn't load how it is now. Check before you print it.`,
});

/** A refusal that leaves the code as it was: signed out, not allowed, too many tries. */
export const codeRefusalOf = (error: unknown): string =>
  refusalOf(error, { changedElsewhere: "", notFound: "" }).message;
