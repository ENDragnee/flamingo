import {
  MAX_LOUNGE_REQUEST_DAYS_AHEAD,
  MAX_ROOM_REQUEST_DAYS_AHEAD,
  REQUEST_MESSAGES,
  type FieldError,
  type PublicLoungeRequest,
  type PublicRoomRequest,
  type RequestReceived,
} from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { addDays, dbDate } from "../../inn";
import { zonedInstant } from "../../lounge";
import { withTx } from "../../transaction";
import { formTokenVerdict, isHoneypotFilled } from "../domain/form-token";
import { phoneLimitMessage, roomsTooSmallMessage, typeTooSmallMessage } from "../domain/notice";
import { normalisePhone, todayIn } from "../domain/request";
import type { RequestSettingsRow } from "../repositories/shared";
import {
  bookableRoomType,
  insertRequest,
  isLiveSection,
  largestBookableGuests,
  lockPhone,
  recentRequestTimes,
  type LoungeRequestRow,
  type RoomRequestRow,
} from "../repositories/submit";
import {
  fieldRefusal,
  notifyNewRequest,
  requestChanged,
  requestNotifier,
  settingsOf,
  type RequestGuestCtx,
} from "./shared";

/**
 * The guest's request forms (FEATURE-0802, EPIC-08/D3 to D5, D15;
 * booking-requests spec). A guest has no actor, so nothing is checked
 * against a permission and nothing is audited (D16); the routes have
 * already checked the address budget and the flags (D6, D7).
 *
 * In order: the form token's age and the hidden field (D5, layers 3 and 4),
 * the fields against today and the database (D3, D4), then, in one
 * transaction, the per-phone limit under its advisory lock (layer 5), the
 * row, the notices and the signal (D15). A request holds no room or table
 * (DEC-0006).
 */

/** What the route learnt of the form (`SubmittedForm` in `@waldo/api`). */
export interface SubmittedForm {
  /** The form token's age, or `null` for a missing, malformed or forged one. */
  tokenAgeMs: number | null;
}

/** The answer to a saved request and to a silent drop alike (D4, D5); it names no id (D6). */
export const REQUEST_RECEIVED: RequestReceived = { message: REQUEST_MESSAGES.received };

/** The 24 hours the phone limit counts (D3, D5): before now, not a calendar day. */
const PHONE_WINDOW_MS = 24 * 60 * 60_000;

/** A room request (spec "Room request form"). */
export function submitRoomRequest(
  ctx: RequestGuestCtx,
  input: PublicRoomRequest,
  form: SubmittedForm,
): Promise<Result<RequestReceived, DomainError>> {
  return submit(ctx, input, form, async (settings, now) => {
    const fields: FieldError[] = [];
    const today = todayIn(now, settings.timezone);
    if (input.checkInDate < today) {
      fields.push(field("checkInDate", REQUEST_MESSAGES.checkInPast));
    } else if (input.checkInDate > addDays(today, MAX_ROOM_REQUEST_DAYS_AHEAD)) {
      fields.push(field("checkInDate", REQUEST_MESSAGES.checkInTooFar));
    }

    if (input.roomTypeId !== undefined) {
      const type = await bookableRoomType(ctx.db, input.roomTypeId);
      if (!type) fields.push(field("roomTypeId", REQUEST_MESSAGES.roomType));
      else if (input.guests > type.maxGuests) {
        fields.push(field("guests", typeTooSmallMessage(type.name, type.maxGuests)));
      }
    } else {
      // "No preference": the largest type a guest may ask for. With none at
      // all there is nothing to compare, and front desk calls back.
      const largest = await largestBookableGuests(ctx.db);
      if (largest !== null && input.guests > largest) {
        fields.push(field("guests", roomsTooSmallMessage(largest)));
      }
    }
    if (fields.length > 0) return err(refusal(fields));

    return ok({
      kind: "room",
      guestName: input.guestName,
      phone: input.phone,
      partySize: input.guests,
      note: noteOf(input.note),
      checkInDate: dbDate(input.checkInDate),
      checkOutDate: dbDate(input.checkOutDate),
      roomTypeId: input.roomTypeId ?? null,
      createdAt: now,
    });
  });
}

/** A lounge table request (spec "Lounge request form"). */
export function submitLoungeRequest(
  ctx: RequestGuestCtx,
  input: PublicLoungeRequest,
  form: SubmittedForm,
): Promise<Result<RequestReceived, DomainError>> {
  return submit(ctx, input, form, async (settings, now) => {
    const fields: FieldError[] = [];
    const today = todayIn(now, settings.timezone);
    const startsAt = zonedInstant(input.date, input.time, settings.timezone);
    if (input.date < today) {
      fields.push(field("date", REQUEST_MESSAGES.datePast));
    } else if (input.date > addDays(today, MAX_LOUNGE_REQUEST_DAYS_AHEAD)) {
      fields.push(field("date", REQUEST_MESSAGES.dateTooFar));
    } else if (startsAt.getTime() <= now.getTime()) {
      fields.push(field("time", REQUEST_MESSAGES.timePast));
    }

    if (input.sectionId !== undefined && !(await isLiveSection(ctx.db, input.sectionId))) {
      fields.push(field("sectionId", REQUEST_MESSAGES.section));
    }
    if (fields.length > 0) return err(refusal(fields));

    return ok({
      kind: "lounge",
      guestName: input.guestName,
      phone: input.phone,
      partySize: input.partySize,
      note: noteOf(input.note),
      startsAt,
      sectionId: input.sectionId ?? null,
      createdAt: now,
    });
  });
}

/** The two forms' shared steps; `check` gives the row to write, or the fields' refusal. */
async function submit(
  ctx: RequestGuestCtx,
  input: { phone: string; website?: string | undefined },
  form: SubmittedForm,
  check: (
    settings: RequestSettingsRow,
    now: Date,
  ) => Promise<Result<RoomRequestRow | LoungeRequestRow, DomainError>>,
): Promise<Result<RequestReceived, DomainError>> {
  // Layer 3: a missing, forged or old token. Layer 4: a bot's form, answered
  // as if saved, with nothing saved, signalled, notified or counted.
  const verdict = formTokenVerdict(form.tokenAgeMs);
  if (verdict === "expired") return err(fieldRefusal("formToken", REQUEST_MESSAGES.formToken));
  if (verdict === "too_fast" || isHoneypotFilled(input.website)) return ok(REQUEST_RECEIVED);

  // The schema normalised the phone; this keeps a caller that skipped it
  // from storing what the guest typed (`booking_request_phone`).
  const phone = normalisePhone(input.phone);
  if (phone === null) return err(fieldRefusal("phone", REQUEST_MESSAGES.phone));

  const now = ctx.clock.now();
  const settings = await settingsOf(ctx.db);
  const checked = await check(settings, now);
  if (!checked.ok) return checked;
  const row = { ...checked.value, phone };

  const notices = requestNotifier(ctx);
  const saved = await withTx(ctx.db, async (tx): Promise<Result<null, DomainError>> => {
    // Layer 5 (spec "Sixth request", "Phone written differently").
    await lockPhone(tx, phone);
    const limit = settings.publicRequestsPerPhoneDay;
    const since = new Date(now.getTime() - PHONE_WINDOW_MS);
    const sent = await recentRequestTimes(tx, phone, since, limit);
    if (sent.length >= limit) {
      // Free again once the oldest of them is 24 hours old.
      const freedAt = sent[0]!.getTime() + PHONE_WINDOW_MS;
      return err({
        code: "rate_limited",
        message: phoneLimitMessage(limit, settings.sitePhone),
        details: {
          reason: "phone_limit",
          retryAfter: Math.max(1, Math.ceil((freedAt - now.getTime()) / 1000)),
        },
      });
    }

    const request = await insertRequest(tx, row);
    await notifyNewRequest(notices, tx, { ...row, id: request.id }, settings.timezone);
    requestChanged(ctx, request.id);
    return ok(null);
  });
  if (!saved.ok) return saved;
  await notices.cleared();
  return ok(REQUEST_RECEIVED);
}

function field(name: string, message: string): FieldError {
  return { field: name, messages: [message] };
}

/** One `validation` refusal naming every wrong field, the first one's message as its own. */
function refusal(fields: FieldError[]): DomainError {
  return { code: "validation", message: fields[0]!.messages[0]!, fields };
}

/** A blank note is no note. */
function noteOf(note: string | undefined): string | null {
  return note === undefined || note === "" ? null : note;
}
