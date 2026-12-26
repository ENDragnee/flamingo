import { AuthorizationError } from "@waldo/authz";
import type { StaffActor } from "@waldo/capabilities";
import type { GuestCtx } from "@waldo/core/service";
import type { Ctx } from "@waldo/core/settings";
import { audit } from "./audit";
import { access, recordDenied, type StaffPrincipal } from "./auth";
import { appCache } from "./cache";
import { clock } from "./clock";
import { db } from "./db";
import { eventCollector } from "./realtime";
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
    clock,
    access: auditedAccess(headers),
    audit,
    events: eventCollector(),
    cache: appCache,
    request: { ...auditRequestFrom(headers), sessionId: principal.sessionId },
  };
}

/** What a guest's request (signed out, `/api/public`) may touch: no actor, no access check. */
export function guestContext(): GuestCtx {
  return { db, clock, events: eventCollector(), cache: appCache };
}

/**
 * The access check, writing each refusal of `assert` to the audit log as the
 * guard does, so a rule a use case checks (the last active admin) is
 * recorded too.
 */
function auditedAccess(headers: Headers): Ctx["access"] {
  return {
    check: access.check,
    can: access.can,
    assert(principal, permission, options = {}) {
      const decision = access.check(principal, permission, options);
      if (decision.allowed) return;
      void recordDenied({
        ...options,
        principal: principal as StaffPrincipal,
        decision,
        headers,
      }).catch(() => {});
      throw new AuthorizationError(decision);
    },
  };
}
