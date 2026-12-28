import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/env";
import { clock } from "./clock";

/**
 * The request forms' token (EPIC-08/D5, layer 3): `{issuedAt}.{mac}`, where
 * `issuedAt` is milliseconds and `mac` is base64url HMAC-SHA256 of
 * `public-form:{issuedAt}` under `BETTER_AUTH_SECRET`, as the SSE tokens
 * are signed with `realtime:` (ARCH-006 §3). The form fetches one when it
 * opens; the route reads its age, and the use case decides what the age
 * means (`formTokenVerdict` in `@waldo/core/requests`). Nothing is stored.
 */
export interface FormTokens {
  /** A new token, issued now. */
  issue(): string;
  /** The token's age in milliseconds, or `null` when it is malformed or its mac is not ours. */
  ageOf(token: string): number | null;
}

/** The label that keeps a form token's mac from passing as any other token's. */
const LABEL = "public-form:";

export function createFormTokens(options: { secret: string; now: () => Date }): FormTokens {
  const sign = (issuedAt: string) =>
    createHmac("sha256", options.secret).update(`${LABEL}${issuedAt}`).digest("base64url");

  return {
    issue() {
      const issuedAt = String(options.now().getTime());
      return `${issuedAt}.${sign(issuedAt)}`;
    },
    ageOf(token) {
      const [issuedAt, mac, extra] = token.split(".");
      // Digits only, of a sane length: no sign, no exponent, no leading zero.
      if (!issuedAt || !mac || extra !== undefined || !/^[1-9]\d{0,15}$/.test(issuedAt)) {
        return null;
      }
      const expected = Buffer.from(sign(issuedAt));
      const given = Buffer.from(mac);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      return options.now().getTime() - Number(issuedAt);
    },
  };
}

/** The app's form tokens, signed with its auth secret on its clock. */
export const formTokens = createFormTokens({
  secret: env.BETTER_AUTH_SECRET,
  now: () => clock.now(),
});
