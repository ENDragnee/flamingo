import type { StaffActor } from "@waldo/capabilities";
import type { Ctx } from "@waldo/core/settings";
import { audit } from "./audit";
import { access, type StaffPrincipal } from "./auth";
import { db } from "./db";
import { auditRequestFrom } from "./request";

/**
 * What a use case in `@waldo/core` may touch, for one request (ARCH-003).
 * The API knows its caller as a `StaffActor`; this app's guard made it, so it
 * is the full `StaffPrincipal`.
 */
export function contextFor(actor: StaffActor, headers: Headers = new Headers()): Ctx {
  const principal = actor as StaffPrincipal;
  return {
    actor: principal,
    db,
    access,
    audit,
    request: { ...auditRequestFrom(headers), sessionId: principal.sessionId },
  };
}
