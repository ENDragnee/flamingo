import { FORM_TOKEN_MAX_AGE_MS, FORM_TOKEN_MIN_AGE_MS } from "@waldo/contracts";

/**
 * The form token's age rules (EPIC-08/D5). The app signs and verifies the
 * token (`apps/web/src/server/form-token.ts`); the route passes its age, or
 * `null` when it is missing, malformed or forged.
 *
 * - `fresh`: from 3 seconds to 2 hours old; the request goes on.
 * - `too_fast`: younger than 3 seconds, so a bot's: the same 201 as a real
 *   request, and nothing saved, signalled or counted (layer 4).
 * - `expired`: older than 2 hours, or not a token at all: `validation` on
 *   `formToken`, "This form has expired. Reload the page and send it again."
 */
export type FormTokenVerdict = "fresh" | "too_fast" | "expired";

export function formTokenVerdict(ageMs: number | null): FormTokenVerdict {
  // A token from the future was not issued by this clock.
  if (ageMs === null || ageMs < 0 || ageMs > FORM_TOKEN_MAX_AGE_MS) return "expired";
  if (ageMs < FORM_TOKEN_MIN_AGE_MS) return "too_fast";
  return "fresh";
}

/** True when the hidden `website` field was filled (layer 4): answered as if saved. */
export function isHoneypotFilled(website: string | undefined): boolean {
  return website !== undefined && website.trim() !== "";
}
