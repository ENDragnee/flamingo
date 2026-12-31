import { ApiError } from "@waldo/api-client";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { isRefused } from "./stock";

/** Someone else changed, counted or archived the item since it was read (DEC-0020). */
export const isChangedElsewhere = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "record_changed";

/** Why a write on the stock was refused, in words that say nothing was saved (EPIC-09/D15). */
export function stockWriteRefusalOf(error: unknown): Refusal {
  if (isRefused(error)) {
    return {
      message:
        "You can't do this now, so nothing was saved. Stock is switched off for you, or your role doesn't include it. Ask admin.",
      fields: {},
    };
  }
  const refusal = refusalOf(error, {
    changedElsewhere:
      "Someone else changed or counted this item meanwhile, so nothing was saved. Check it, then try again.",
    notFound: "This stock item no longer exists, so nothing was saved.",
  });
  switch (refusalReason(error)) {
    case "archived":
      return {
        message:
          "This item has been archived, so nothing was saved. Admin can restore it from the archived items.",
        fields: {},
      };
    // The server says which name, and whether an archived item has it.
    case "name_taken":
      return { message: refusal.message, fields: { name: refusal.message } };
    default:
      return refusal;
  }
}

/** The refusal's message, unless the form says it at one of its own fields. */
export const messageBeside = (refusal: Refusal | null, fields: readonly string[]): string | null =>
  refusal && !fields.some((field) => refusal.fields[field]) ? refusal.message : null;
