import {
  MAX_DECLINE_REASON,
  REQUEST_MESSAGES,
  type DeclineRequest,
  type RequestView,
} from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { toRequestView } from "../domain/view";
import { decide, lockRequest, requestViewRow } from "../repositories/shared";
import {
  dismissRequestNotices,
  fieldRefusal,
  HANDLE_REQUESTS,
  notOpen,
  recordRequest,
  REQUEST_NOT_FOUND,
  requestChanged,
  requestNotifier,
  settingsOf,
} from "./shared";

/**
 * Declining a request (FEATURE-0803; EPIC-08/D13, D15, D16), for front desk
 * (`requests.request.handle`). The reason is for staff; the guest hears the
 * outcome by phone (Q-06).
 */

/** The reason, trimmed, or the refusal on `reason`: 1 to 200 characters (D13). */
function reasonOf(input: DeclineRequest): Result<string, DomainError> {
  const reason = input.reason.trim();
  if (reason.length === 0) return err(fieldRefusal("reason", REQUEST_MESSAGES.reasonMissing));
  if (reason.length > MAX_DECLINE_REASON) {
    return err(fieldRefusal("reason", REQUEST_MESSAGES.reasonTooLong));
  }
  return ok(reason);
}

/**
 * `POST /requests/{id}/decline { version, reason }` (D13): under the
 * request's lock, `open → declined` with the reason, who and when; then
 * the `booking-request.declined` entry (D16), `request.changed` and the
 * dismissal of every notice of the request (D15), all in one transaction.
 * A request already decided is `conflict` with `details.reason = "not_open"`
 * and `details.status`; one changed since it was read is `record_changed`
 * (D14). Answers the request's view as declined.
 */
export async function declineRequest(
  ctx: Ctx,
  id: string,
  input: DeclineRequest,
): Promise<Result<RequestView, DomainError>> {
  ctx.access.assert(ctx.actor, HANDLE_REQUESTS);
  if (!isUuid(id)) return err(REQUEST_NOT_FOUND);
  const reason = reasonOf(input);
  if (!reason.ok) return reason;

  const notices = requestNotifier(ctx);
  const result = await withTx(ctx.db, async (tx): Promise<Result<RequestView, DomainError>> => {
    const row = await lockRequest(tx, id);
    if (!row) return err(REQUEST_NOT_FOUND);
    if (row.status !== "open") return err(notOpen(row.status));
    if (row.version !== input.version) return err(RECORD_CHANGED);

    const now = ctx.clock.now();
    const decided = await decide(
      tx,
      row,
      { status: "declined", declineReason: reason.value },
      { id: ctx.actor.id, at: now },
    );
    if (!decided.ok) return decided;
    await recordRequest(
      ctx,
      tx,
      "booking-request.declined",
      row,
      { status: row.status, kind: row.kind },
      { status: "declined", reason: reason.value },
    );
    requestChanged(ctx, id);
    await dismissRequestNotices(notices, tx, id);

    const view = await requestViewRow(tx, id);
    if (!view) throw new Error(`Request ${id} vanished inside its transaction`);
    const { timezone } = await settingsOf(tx);
    return ok(toRequestView(view, { now, timeZone: timezone }));
  });
  if (result.ok) await notices.cleared();
  return result;
}
